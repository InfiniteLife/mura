// Inspect headers without decoding a potentially large cloud reference into native memory.
export function tripoImageSize(data:Buffer,mime:string):[number,number] {
  if (mime==='image/png' && data.length>=24 && data.toString('ascii',12,16)==='IHDR') return [data.readUInt32BE(16),data.readUInt32BE(20)]
  if (mime==='image/webp') {
    for (let p=12;p+8<=data.length;) {
      const tag=data.toString('ascii',p,p+4), size=data.readUInt32LE(p+4), start=p+8
      if (start+size>data.length) break
      if (tag==='VP8X' && size>=10) return [1+data.readUIntLE(start+4,3),1+data.readUIntLE(start+7,3)]
      if (tag==='VP8L' && size>=5 && data[start]===0x2f) {
        const bits=data.readUInt32LE(start+1)
        return [1+(bits & 0x3fff),1+((bits>>>14)&0x3fff)]
      }
      if (tag==='VP8 ' && size>=10 && data[start+3]===0x9d && data[start+4]===1 && data[start+5]===0x2a)
        return [data.readUInt16LE(start+6)&0x3fff,data.readUInt16LE(start+8)&0x3fff]
      p=start+size+(size%2)
    }
  }
  if (mime==='image/jpeg') {
    let p=2
    while (p+4<=data.length && data[p]===0xff) {
      while (p<data.length && data[p]===0xff) p++
      const tag=data[p++]
      if (tag===0xda || tag===0xd9 || p+2>data.length) break
      if (tag===0x01 || (tag>=0xd0 && tag<=0xd7)) continue
      const length=data.readUInt16BE(p)
      if (length<2 || p+length>data.length) break
      if (tag>=0xc0 && tag<=0xcf && ![0xc4,0xc8,0xcc].includes(tag) && length>=8) return [data.readUInt16BE(p+5),data.readUInt16BE(p+3)]
      p+=length
    }
  }
  throw new Error('Cannot read reference image dimensions. Choose a valid PNG, JPEG or WebP.')
}
export function checkEditImage(data:Buffer,mime:string) {
  const [w,h]=tripoImageSize(data,mime)
  if (Math.min(w,h)<14 || w*h>36_000_000 || w>3*h || h>3*w)
    throw new Error('Image-edit references need at least 14 pixels per side, at most 36 MP, and a 1:3 to 3:1 aspect ratio.')
}
