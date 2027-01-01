// Copyright 2026 GIBEREZ
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use libloading::Library;
use memmap2::Mmap;
use serde_json::{json, Value};
use std::ffi::{c_char, c_void, CStr, CString};
use std::fs::File;
use std::io::{self, BufRead, Write};
use std::ptr::{null, null_mut};
use std::time::Instant;

#[repr(C)]
struct Tensor {
    name: *const c_char,
    data: *const f32,
    rank: u32,
    size: [u32; 4],
}
type Context = *mut c_void;
type Sink = unsafe extern "C" fn(*const Tensor, Context) -> i32;
type Run = unsafe extern "C" fn(
    Context,
    *const Tensor,
    u32,
    *const *const c_char,
    u32,
    Sink,
    Context,
) -> i32;
type Open = unsafe extern "C" fn(*mut Context, *const u16, *const u16, i32, i32, i32) -> i32;
type Close = unsafe extern "C" fn(Context);
type Device = unsafe extern "C" fn(i32, i32) -> *const c_char;
type Result<T> = std::result::Result<T, String>;

struct Output {
    file: File,
    offset: usize,
    tensors: Vec<Value>,
}
// Adapter owns all tensor pointers. Copy into the task file before returning.
unsafe extern "C" fn collect(tensor: *const Tensor, user: Context) -> i32 {
    let t = &*tensor;
    let out = &mut *(user as *mut Output);
    if !(1..=4).contains(&t.rank) || t.data.is_null() || t.name.is_null() {
        return -1;
    }
    let shape = &t.size[..t.rank as usize];
    let Some(bytes) = shape
        .iter()
        .try_fold(4usize, |n, x| n.checked_mul(*x as usize))
    else {
        return -1;
    };
    if bytes == 0 || bytes > (128 << 20) - out.offset {
        return -1;
    }
    if out
        .file
        .write_all(std::slice::from_raw_parts(t.data.cast::<u8>(), bytes))
        .is_err()
    {
        return -1;
    }
    out.tensors.push(json!({"name":CStr::from_ptr(t.name).to_string_lossy(), "shape":shape, "offset":out.offset, "length":bytes/4}));
    out.offset += bytes;
    0
}
struct Engine {
    open: Open,
    close: Close,
    run: Run,
    device: Device,
    context: Context,
    key: Value,
    _library: Library,
}
impl Drop for Engine {
    fn drop(&mut self) {
        unsafe {
            (self.close)(self.context);
        }
    }
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn wide(s: &Value) -> Vec<u16> {
    s.as_str().unwrap_or("").encode_utf16().chain([0]).collect()
}
fn name(v: &Value) -> Result<CString> {
    CString::new(v.as_str().unwrap_or("")).map_err(err)
}
fn checked(status: i32) -> Result<()> {
    if status == 0 {
        return Ok(());
    }
    let reason = match status {
        -1 => "设备不可用",
        -2 => "无法读取 param",
        -3 => "NCNN 拒绝所选后端",
        -4 => "设备不支持所选存储格式",
        -5 => "模型权重读取失败",
        -6 => "模型输入或输出为空",
        -7 => "输入数量不匹配",
        -8 => "张量维度错误",
        -9 => "输入名称无效",
        -10 => "输出名称无效或推理失败",
        -11 => "仅支持 FP32 pack1 输出",
        -12 => "输出超过 128 MiB 或写入失败",
        _ => "原生推理失败",
    };
    Err(format!("{} ({})", reason, status))
}
impl Engine {
    // Only a trusted adapter selected by the desktop may enter this process.
    unsafe fn new(path: String) -> Result<Self> {
        let lib = Library::new(path).map_err(err)?;
        if lib
            .get::<unsafe extern "C" fn() -> u32>(b"studio_version")
            .map_err(err)?()
            != 1
        {
            return Err("Adapter ABI mismatch".into());
        }
        Ok(Self {
            open: *lib.get(b"studio_open").map_err(err)?,
            close: *lib.get(b"studio_close").map_err(err)?,
            run: *lib.get(b"studio_run").map_err(err)?,
            device: *lib.get(b"studio_device").map_err(err)?,
            context: null_mut(),
            key: Value::Null,
            _library: lib,
        })
    }
    fn invoke(&mut self, r: &Value) -> Result<Value> {
        if r["jsonrpc"] != "2.0" || r["params"]["protocol"] != 1 {
            return Err("Protocol mismatch".into());
        }
        let p = &r["params"];
        if r["method"] == "devices" {
            let mut list = vec![];
            for backend in 0..=2 {
                for index in 0..32 {
                    let s = unsafe { (self.device)(backend, index) };
                    if s.is_null() {
                        break;
                    }
                    list.push(json!({"backend":backend,"index":index,"name":unsafe{CStr::from_ptr(s)}.to_string_lossy()}));
                }
            }
            return Ok(json!(list));
        }
        if r["method"] != "infer" {
            return Err("Unknown method".into());
        }
        let model = &p["model"];
        let cached = self.key == *model && !self.context.is_null();
        if !cached {
            unsafe { (self.close)(self.context) };
            self.context = null_mut();
            self.key = Value::Null;
            let param = wide(&model["param"]);
            let bin = wide(&model["bin"]);
            let path = |v: &Vec<u16>| if v.len() > 1 { v.as_ptr() } else { null() };
            checked(unsafe {
                (self.open)(
                    &mut self.context,
                    path(&param),
                    path(&bin),
                    model["backend"].as_i64().unwrap_or(0) as i32,
                    model["device"].as_i64().unwrap_or(0) as i32,
                    model["precision"].as_i64().unwrap_or(0) as i32,
                )
            })?;
            self.key = model.clone();
        }
        let inputs = p["inputs"].as_array().ok_or("Missing inputs")?;
        let names = inputs
            .iter()
            .map(|x| name(&x["name"]))
            .collect::<Result<Vec<_>>>()?;
        let mut tensors = vec![];
        let file = File::open(p["input"].as_str().ok_or("Missing buffer")?).map_err(err)?;
        let memory = unsafe { Mmap::map(&file).map_err(err)? };
        if memory.len() > 128 << 20 {
            return Err("Input too large".into());
        }
        let mut offset = 0;
        for (i, t) in inputs.iter().enumerate() {
            let shape = t["shape"].as_array().ok_or("Missing shape")?;
            if !(1..=4).contains(&shape.len()) {
                return Err("Invalid rank".into());
            }
            let mut size = [1u32; 4];
            let mut bytes = 4usize;
            for (j, dim) in shape.iter().enumerate() {
                let d = dim
                    .as_u64()
                    .filter(|n| (1..=33554432).contains(n))
                    .ok_or("Invalid shape")?;
                size[j] = d as u32;
                bytes = bytes
                    .checked_mul(d as usize)
                    .filter(|b| *b <= memory.len() - offset)
                    .ok_or("Shape exceeds buffer")?;
            }
            tensors.push(Tensor {
                name: names[i].as_ptr(),
                rank: shape.len() as u32,
                size,
                data: memory[offset..].as_ptr().cast(),
            });
            offset += bytes;
        }
        let outputs = p["outputs"]
            .as_array()
            .ok_or("Missing outputs")?
            .iter()
            .map(name)
            .collect::<Result<Vec<_>>>()?;
        let pointers = outputs.iter().map(|x| x.as_ptr()).collect::<Vec<_>>();
        if offset != memory.len() || pointers.is_empty() || inputs.len() > 64 || outputs.len() > 64
        {
            return Err("Invalid IO layout".into());
        }
        let mut out = Output {
            file: File::create(p["output"].as_str().ok_or("Missing output")?).map_err(err)?,
            offset: 0,
            tensors: vec![],
        };
        let start = Instant::now();
        checked(unsafe {
            (self.run)(
                self.context,
                tensors.as_ptr(),
                tensors.len() as u32,
                pointers.as_ptr(),
                pointers.len() as u32,
                collect,
                (&mut out as *mut Output).cast(),
            )
        })?;
        Ok(json!({"outputs":out.tensors,"cached":cached,"ms":start.elapsed().as_secs_f64()*1000.0}))
    }
}
fn main() -> Result<()> {
    let mut engine = unsafe { Engine::new(std::env::args().nth(1).ok_or("Missing adapter")?)? };
    for line in io::stdin().lock().lines() {
        let request: Value = serde_json::from_str(&line.map_err(err)?).map_err(err)?;
        let response = match engine.invoke(&request) {
            Ok(value) => json!({"jsonrpc":"2.0","id":request["id"],"result":value}),
            Err(message) => {
                json!({"jsonrpc":"2.0","id":request["id"],"error":{"code":-32000,"message":message}})
            }
        };
        println!("{response}");
        io::stdout().flush().map_err(err)?;
    }
    // No hot unloading of a GPU backend. Its global destructors may call the
    // driver under the Windows loader lock. The process owns one DLL until exit.
    unsafe { (engine.close)(engine.context) };
    std::mem::forget(engine);
    Ok(())
}
