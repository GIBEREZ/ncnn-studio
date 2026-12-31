import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
const local = resolve('.local')
const ncnn = resolve(process.env.NCNN_SOURCE_DIR || '../ncnn-cuda')
for (const file of ['CMakeLists.txt', 'src/net.h', 'LICENSE.txt']) {
  if (!existsSync(join(ncnn, file))) {
    throw Error('Missing ' + file + ' in ' + ncnn + '. Set NCNN_SOURCE_DIR to the ncnn source tree.')
  }
}
if (existsSync(join(local, 'cargo/bin/cargo.exe'))) {
  process.env.CARGO_HOME = join(local, 'cargo')
  process.env.RUSTUP_HOME = join(local, 'rustup')
  process.env.Path = join(local, 'cargo/bin') + ';' + process.env.Path
}
function run(tool, ...args) {
  const res = spawnSync(tool, args, { stdio: 'inherit' })
  if (res.error) throw res.error
  if (res.status !== 0) throw Error(tool + ' failed')
}
const build = (dir, target) =>
  run('cmake', '--build', dir, '--config', 'Release', '--target', target, '--', '/m:1', '/p:CL_MPCount=6')
process.env.RUSTFLAGS = '-C target-feature=+crt-static'
run(
  'cargo',
  'build',
  '--locked',
  '--manifest-path',
  'packages/native/runtime/Cargo.toml',
  '--target-dir',
  '.local/build/runtime',
  '--release'
)
run(
  'cmake',
  '-S',
  ncnn,
  '-B',
  '.local/build/portable',
  '-A',
  'x64',
  ...[
    'CUDA',
    'VULKAN',
    'OPENMP',
    'RUNTIME_CPU',
    'AVX',
    'BUILD_TOOLS',
    'BUILD_EXAMPLES',
    'BUILD_BENCHMARK',
    'BUILD_TESTS'
  ].map((k) => '-DNCNN_' + k + '=OFF'),
  '-DNCNN_INSTALL_SDK=ON',
  '-DNCNN_BUILD_WITH_STATIC_CRT=ON',
  '-DCMAKE_INSTALL_PREFIX=' + resolve('.local/portable-sdk')
)
build('.local/build/portable', 'install')
run(
  'cmake',
  '-S',
  'packages/native/adapter',
  '-B',
  '.local/build/builtin',
  '-A',
  'x64',
  '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded',
  '-Dncnn_DIR=' + resolve('.local/portable-sdk/lib/cmake/ncnn')
)
build('.local/build/builtin', 'ncnn-adapter')
mkdirSync('.local/bundle', { recursive: true })
for (const [src, name] of [
  ['.local/build/runtime/release/ncnn-runtime.exe', 'ncnn-runtime.exe'],
  ['.local/build/builtin/Release/ncnn-adapter.dll', 'ncnn-adapter.dll'],
  [join(ncnn, 'LICENSE.txt'), 'NCNN-LICENSE.txt']
])
  copyFileSync(src, join('.local/bundle', name))
