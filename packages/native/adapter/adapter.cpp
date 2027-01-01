// Copyright 2026 GIBEREZ
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

#include "adapter.h"
#include <net.h>
#include <gpu.h>
#include <algorithm>
#include <cstring>
#include <memory>

uint32_t studio_version() { return 1; }

const char* studio_device(int backend, int index)
{
    if (index < 0) return nullptr;
    if (backend == 0 && index == 0) return "CPU";
#if NCNN_CUDA
    if (backend == 1 && index < ncnn::get_gpu_count_cuda())
        return ncnn::get_gpu_info_cuda(index).device_name();
#endif
#if NCNN_VULKAN
    if (backend == 2 && ncnn::create_gpu_instance() == 0 && index < ncnn::get_gpu_count())
        return ncnn::get_gpu_info(index).device_name();
#endif
    return nullptr;
}

int studio_open(void** handle, const wchar_t* param, const wchar_t* weights, int backend, int device, int precision)
try
{
    if (!handle || !studio_device(backend, device)) return -1;
    auto net = std::make_unique<ncnn::Net>();
    auto& opt = net->opt;
    opt.num_threads = std::min(8, opt.num_threads);
    opt.use_fp16_packed = opt.use_fp16_storage = precision == 1;
    opt.use_fp16_arithmetic = false;
    opt.use_bf16_storage = precision == 2;
    opt.use_int8_inference = true;
#if NCNN_CUDA
    opt.use_cuda = backend == 1;
    if (opt.use_cuda) net->set_cuda_device(device);
#endif
#if NCNN_VULKAN
    opt.use_vulkan_compute = backend == 2;
    if (opt.use_vulkan_compute) net->set_vulkan_device(device);
#endif
    // The diagnostic path goes through the same parser, extractor and device selection.
    static const char check[] = "7767517\n2 2\nInput source 0 1 x\nReLU act 1 1 x y\n";
    if ((param ? net->load_param(param) : net->load_param_mem(check)) != 0) return -2;
#if NCNN_CUDA
    if (backend == 1 && !opt.use_cuda) return -3;
#endif
#if NCNN_VULKAN
    if (backend == 2 && !opt.use_vulkan_compute) return -3;
#endif
    if ((precision == 1 && !opt.use_fp16_storage) || (precision == 2 && !opt.use_bf16_storage))
        return -4;
    alignas(16) static const unsigned char empty[16] = {};
    if (weights ? net->load_model(weights) != 0 : net->load_model(empty) != 0) return -5;
    if (net->input_names().empty() || net->output_names().empty()) return -6;
    *handle = net.release();
    return 0;
}
catch (...) { return -100; }

void studio_close(void* handle)
{
    delete static_cast<ncnn::Net*>(handle);
#if NCNN_VULKAN
    // Each worker owns at most one Net. Release its Vulkan device before
    // Windows starts detaching ncnn.dll and the graphics driver on exit.
    ncnn::destroy_gpu_instance();
#endif
}

int studio_run(void* handle, const StudioTensor* inputs, uint32_t count, const char* const* outputs,
               uint32_t nout, StudioSink sink, void* user)
try
{
    auto& net = *static_cast<ncnn::Net*>(handle);
    auto ex = net.create_extractor();
    if (count != net.input_names().size()) return -7;
    for (uint32_t i = 0; i < count; i++)
    {
        const auto& t = inputs[i];
        ncnn::Mat m;
        const int w = t.size[0], h = t.size[1];
        if (t.rank == 1) m.create(w);
        else if (t.rank == 2) m.create(w, h);
        else if (t.rank == 3) m.create(w, h, (int)t.size[2]);
        else if (t.rank == 4) m.create(w, h, (int)t.size[2], (int)t.size[3]);
        else return -8;
        if (m.empty()) return -100;
        const size_t plane = (size_t)m.w * m.h * m.d;
        for (int q = 0; q < m.c; ++q)
            std::memcpy((float*)m.data + q * m.cstep, t.data + q * plane, plane * sizeof(float));
        if (ex.input(*t.name ? t.name : net.input_names()[i], m)) return -9;
    }
    for (uint32_t i = 0; i < nout; ++i)
    {
        ncnn::Mat m;
        const char* name = *outputs[i] ? outputs[i] : net.output_names()[0];
        if (ex.extract(name, m) || m.empty()) return -10;
        if (m.elempack != 1 || m.elemsize != 4u) return -11;
        const size_t plane = (size_t)m.w * m.h * m.d;
        if (plane * m.c > 33554432u) return -12;
        StudioTensor t{name, (float*)m.data, (uint32_t)m.dims,
                       {(uint32_t)m.w, (uint32_t)m.h, (uint32_t)(m.dims == 3 ? m.c : m.d), (uint32_t)m.c}};
        std::unique_ptr<float[]> contiguous;
        if (m.c > 1 && m.cstep != plane)
        {
            contiguous.reset(new float[plane * m.c]);
            for (int q = 0; q < m.c; ++q)
                std::memcpy(contiguous.get() + q * plane, (const float*)m.data + q * m.cstep, plane * sizeof(float));
            t.data = contiguous.get();
        }
        if (sink(&t, user)) return -12;
    }
    return 0;
}
catch (...) { return -100; }
