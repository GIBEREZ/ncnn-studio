import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { resolve } from 'node:path'

const src = 'packages/desktop/'
// The renderer has its own Vite root. Keep all three targets next to one another.
const output = (target: string) => resolve('.local/out', target)
export default defineConfig({
  main: {
    build: {
      outDir: output('main'),
      externalizeDeps: false,
      rollupOptions: {
        input: {
          'sdk-unpack': resolve(src + 'main/sdk-unpack.ts'),
          index: resolve(src + 'main/index.ts'),
          sandbox: resolve(src + 'main/sandbox.ts')
        },
        external: ['node:sqlite'],
        output: { entryFileNames: '[name].js' }
      }
    }
  },
  preload: {
    build: {
      outDir: output('preload'),
      rollupOptions: {
        input: { index: resolve(src + 'preload/index.ts'), companion: resolve(src + 'preload/companion.ts') }
      }
    }
  },
  renderer: {
    root: src + 'renderer',
    plugins: [react(), tailwind()],
    build: {
      outDir: output('renderer'),
      emptyOutDir: true,
      rollupOptions: { input: { index: resolve(src + 'renderer/index.html') } }
    }
  }
})
