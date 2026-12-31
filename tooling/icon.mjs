import { Resvg } from '@resvg/resvg-js'
import ico from 'png-to-ico'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const svg = readFileSync('assets/ncnn.svg')
const cat = (width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render()
const icon = await ico([16, 24, 32, 48, 64, 128, 256].map((width) => cat(width).asPng()))
mkdirSync('.local/bundle', { recursive: true })
writeFileSync('.local/bundle/studio.ico', icon)

// NSIS Modern UI uses 24-bit Windows bitmaps, with aligned BGR rows stored bottom-up.
function wizardBitmap(width, height, size, left, background) {
  const pixels = cat(size).pixels
  const top = Math.floor((height - size) / 2)
  const stride = Math.ceil((width * 3) / 4) * 4
  const bmp = Buffer.alloc(54 + stride * height)
  bmp.write('BM')
  bmp.writeUInt32LE(bmp.length, 2)
  bmp.writeUInt32LE(54, 10)
  bmp.writeUInt32LE(40, 14)
  bmp.writeUInt32LE(width, 18)
  bmp.writeUInt32LE(height, 22)
  bmp.writeUInt16LE(1, 26)
  bmp.writeUInt16LE(24, 28)
  bmp.writeUInt32LE(stride * height, 34)
  bmp.fill(background, 54)
  for (let y = 0; y < size; y++) {
    const row = 54 + (height - 1 - top - y) * stride
    for (let x = 0; x < size; x++) {
      const src = (y * size + x) * 4
      const dst = row + (left + x) * 3
      bmp[dst] = pixels[src + 2]
      bmp[dst + 1] = pixels[src + 1]
      bmp[dst + 2] = pixels[src]
    }
  }
  return bmp
}

mkdirSync('.local/installer', { recursive: true })
writeFileSync('.local/installer/header.bmp', wizardBitmap(150, 57, 48, 90, 255))
writeFileSync('.local/installer/sidebar.bmp', wizardBitmap(164, 314, 112, 26, 245))
