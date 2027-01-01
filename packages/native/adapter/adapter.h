// Copyright 2026 GIBEREZ
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

#pragma once
#include <stdint.h>

#define STUDIO_API extern "C" __declspec(dllexport)

// ABI 1, Windows x64. Pointers remain borrowed for the duration of the call.
// Planar float32, extents in NCNN order (w, h, [d], c). No padding crosses the ABI.
struct StudioTensor
{
    const char* name;
    const float* data;
    uint32_t rank;
    uint32_t size[4];
};

using StudioSink = int (*)(const StudioTensor*, void*);
STUDIO_API uint32_t studio_version();
STUDIO_API const char* studio_device(int backend, int index);
STUDIO_API int studio_open(void** handle, const wchar_t* param, const wchar_t* weights, int backend, int device, int precision);
STUDIO_API void studio_close(void* handle);
STUDIO_API int studio_run(void* handle, const StudioTensor* inputs, uint32_t count, const char* const* outputs, uint32_t nout, StudioSink sink, void* user);
