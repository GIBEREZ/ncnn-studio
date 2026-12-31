// Only this utility process embeds QuickJS. Guest JS has no Node or Electron bindings.
import variant from '@jitl/quickjs-singlefile-cjs-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'

const port = process.parentPort
const send = (data: unknown) => port.postMessage(data)
const moduleReady = newQuickJSWASMModuleFromVariant(variant)
let receive: ((data: unknown) => void) | undefined
let started = false
port.on('message', ({ data }) => {
  if (!started) {
    started = true
    void execute(data).catch((error) => send({ error: String(error).slice(0, 1200) }))
  } else if (receive) {
    const resolve = receive
    receive = undefined
    resolve(data)
  }
})

async function execute({ code, ctx }: { code: string; ctx: unknown }) {
  const vm = (await moduleReady).newContext()
  vm.runtime.setMemoryLimit(64 << 20)
  vm.runtime.setMaxStackSize(512 << 10)
  let until = Date.now() + 2500
  vm.runtime.setInterruptHandler(() => Date.now() > until)
  function evaluate(source: string) {
    const result = vm.evalCode(source, 'studio.js')
    if (result.error) {
      const message = vm.dump(result.error)
      result.error.dispose()
      throw Error(message?.message || String(message))
    }
    const v = result.value
    try {
      return vm.typeof(v) === 'string' ? vm.getString(v) : ''
    } finally {
      v.dispose()
    }
  }
  try {
    evaluate(`"use strict";
    let response, pending, wake, exports={};
    function rpc(op,...args) {
      if(pending) throw Error('请按顺序 await SDK 调用');
      pending={op,args};
      return new Promise(resolve=>wake=resolve);
    }
    const studio=Object.freeze({
      infer:arg=>rpc('infer',arg), progress:s=>rpc('progress',s),
      read:(h,o=0,n=4096)=>rpc('read',h,o,n),
      get:key=>rpc('get',key), set:(key,v)=>rpc('set',key,v)
    });
    (function(exports){${code}\n})(exports);
    Promise.resolve(exports.default(${JSON.stringify(ctx)},studio)).then(
      value=>response={value:typeof value==='string'?{text:value}:value},
      reason=>response={error:String(reason)}
    );`)
    for (let i = 0; i < 256; i++) {
      const jobs = vm.runtime.executePendingJobs(5000)
      if (jobs.error) {
        const e = vm.dump(jobs.error)
        jobs.error.dispose()
        throw Error(e?.message || String(e))
      }
      const raw = evaluate(
        'JSON.stringify(response || (pending ? {request:pending} : {error:"应用未返回结果"}))'
      )
      if (!raw || raw.length > 4 << 20) throw Error('应用消息为空或超限')
      const result = JSON.parse(raw)
      if (!result.request) {
        send(result)
        return
      }
      const reply = await new Promise((resolve) => {
        receive = resolve
        send(result)
      })
      until = Date.now() + 2500
      evaluate(`pending=null;wake(${JSON.stringify(reply ?? null)})`)
    }
    throw Error('应用调用次数超限')
  } finally {
    vm.dispose()
  }
}
