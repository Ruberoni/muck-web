#!/usr/bin/env node
// Convierte el césped de KayKit Forest Nature Pack (CC0) en public/models/nature/grass.glb: las matas verdes que
// sustituyen a la hierba de siempre y una versión morada y baja para las manchas del bosque. Igual que
// scripts/build-nature.mjs, los colores de la textura se hornean en los vértices: el juego no carga texturas para la
// decoración, solo geometría con COLOR_0.
// Uso: node scripts/build-grass.mjs [carpeta con KayKit OBJ + forest_texture.png]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const SRC = process.argv[2] ?? 'scripts/assets/kaykit'
const OUT = 'public/models/nature/grass.glb'
const GREEN_HEIGHT = 0.5
const COVER_HEIGHT = 0.3

if (!existsSync(join(SRC, 'forest_texture.png'))) {
  console.error(`No encuentro forest_texture.png en ${SRC}`)
  process.exit(1)
}

// --- Leer los OBJ ---

function readMtl(dir, file) {
  const materials = new Map()
  let current = null
  for (const line of readFileSync(join(dir, file), 'utf8').split(/\r?\n/)) {
    const [key, ...rest] = line.trim().split(/\s+/)
    if (key === 'newmtl') materials.set((current = rest.join(' ')), { kd: [1, 1, 1], map: null })
    else if (key === 'Kd' && current) materials.get(current).kd = rest.map(Number)
    else if (key === 'map_Kd' && current) materials.get(current).map = rest.join(' ')
  }
  return materials
}

/** Los triángulos de un OBJ, con la UV del centro de cada uno. */
function readObj(dir, file) {
  const v = []
  const vt = []
  const faces = []
  let material = null
  let mtl = null
  for (const line of readFileSync(join(dir, file), 'utf8').split(/\r?\n/)) {
    const [key, ...rest] = line.trim().split(/\s+/)
    if (key === 'v') v.push(rest.slice(0, 3).map(Number))
    else if (key === 'vt') vt.push(rest.slice(0, 2).map(Number))
    else if (key === 'usemtl') material = rest.join(' ')
    else if (key === 'mtllib') mtl = rest.join(' ')
    else if (key === 'f') {
      const corners = rest.map((c) => {
        const [pi, ti] = c.split('/').map((n) => (n ? Number(n) : null))
        return { p: v[pi < 0 ? v.length + pi : pi - 1], t: ti === null ? null : vt[ti < 0 ? vt.length + ti : ti - 1] }
      })
      for (let i = 1; i + 1 < corners.length; i++) faces.push({ corners: [corners[0], corners[i], corners[i + 1]], material })
    }
  }
  return { faces, materials: mtl ? readMtl(dir, mtl) : new Map() }
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const hex = (h) => [1, 3, 5].map((i) => srgbToLinear(parseInt(h.slice(i, i + 2), 16) / 255))

let texturePixels = null
/** El color de la textura en la UV (u, v), en lineal. */
async function sampleTexture(path, u, v) {
  if (!texturePixels) {
    const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    texturePixels = { data, width: info.width, height: info.height }
  }
  const { data, width, height } = texturePixels
  const x = Math.min(width - 1, Math.floor((((u % 1) + 1) % 1) * width))
  const y = Math.min(height - 1, Math.floor((1 - (((v % 1) + 1) % 1)) * height))
  const i = (y * width + x) * 4
  return [data[i], data[i + 1], data[i + 2]].map((c) => srgbToLinear(c / 255))
}

/** Los triángulos de un OBJ con el color de su textura, ya en lineal. */
async function load(dir, file) {
  const { faces, materials } = readObj(dir, file)
  const tris = []
  for (const { corners, material } of faces) {
    const def = materials.get(material) ?? { kd: [1, 1, 1], map: null }
    const uv = corners[0].t && [0, 1].map((k) => (corners[0].t[k] + corners[1].t[k] + corners[2].t[k]) / 3)
    const sampled = uv ? await sampleTexture(join(dir, def.map.replace(/^.*[\\/]/, '')), uv[0], uv[1]) : [1, 1, 1]
    tris.push({ p: corners.map((c) => [...c.p]), color: sampled.map((c, i) => c * def.kd[i]) })
  }
  return tris
}

// --- Retocar la geometría ---

const each = (tris, f) => tris.map((t) => ({ ...t, p: t.p.map((q) => f([...q])) }))
const translate = (tris, [dx, dy, dz]) => each(tris, ([x, y, z]) => [x + dx, y + dy, z + dz])
const scale = (tris, s) => each(tris, ([x, y, z]) => [x * s, y * s, z * s])

function bounds(tris) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const { p } of tris) for (const q of p) for (let i = 0; i < 3; i++) (min[i] = Math.min(min[i], q[i])), (max[i] = Math.max(max[i], q[i]))
  return { min, max }
}

/** Apoya la mata en y = 0, la centra en XZ y la escala a `height` de alto. */
function prepare(tris, height) {
  const { min, max } = bounds(tris)
  const centered = translate(tris, [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2])
  return scale(centered, height / (max[1] - min[1]))
}

const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t)
/** Rampa violeta con la misma luminancia que el verde original: el césped se lee morado, no gris. */
const PURPLE_DARK = hex('#3b1f61')
const PURPLE_LIGHT = hex('#c59bef')
function purple(color) {
  const l = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]
  const t = Math.min(1, Math.max(0, (l - 0.12) / 0.38))
  return mix(PURPLE_DARK, PURPLE_LIGHT, t)
}

// --- Escribir el .glb ---

/** Los triángulos como malla con índices: junta los vértices iguales (posición y color). */
function indexed(tris) {
  const positions = []
  const colors = []
  const indices = []
  const seen = new Map()
  for (const t of tris) {
    for (const q of t.p) {
      const key = `${q.map((c) => c.toFixed(4))}|${t.color.map((c) => c.toFixed(3))}`
      let index = seen.get(key)
      if (index === undefined) {
        index = positions.length / 3
        seen.set(key, index)
        positions.push(...q)
        colors.push(...t.color.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255)), 255)
      }
      indices.push(index)
    }
  }
  return { positions: new Float32Array(positions), colors: new Uint8Array(colors), indices: new Uint32Array(indices) }
}

/** Lo que se va escribiendo en un `.glb`: accessors, vistas y binario (como scripts/build-nature.mjs). */
class Writer {
  accessors = []
  bufferViews = []
  parts = []
  length = 0

  add(bytes, { count, type, componentType, target, min, max, normalized }) {
    const padding = (4 - (this.length % 4)) % 4
    if (padding) this.parts.push(Buffer.alloc(padding))
    this.length += padding
    this.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.length, target })
    this.parts.push(bytes)
    this.length += bytes.length
    this.accessors.push({ bufferView: this.bufferViews.length - 1, componentType, count, type, ...(min ? { min, max } : {}), ...(normalized ? { normalized } : {}) })
    return this.accessors.length - 1
  }

  mesh({ positions, colors, indices }) {
    const min = [0, 1, 2].map((i) => Math.min(...positions.filter((_, k) => k % 3 === i)))
    const max = [0, 1, 2].map((i) => Math.max(...positions.filter((_, k) => k % 3 === i)))
    const count = positions.length / 3
    const small = count < 65536
    const attributes = {
      POSITION: this.add(Buffer.from(positions.buffer), { count, type: 'VEC3', componentType: 5126, target: 34962, min, max }),
      COLOR_0: this.add(Buffer.from(colors.buffer), { count, type: 'VEC4', componentType: 5121, target: 34962, normalized: true }),
    }
    return {
      attributes,
      indices: this.add(Buffer.from((small ? Uint16Array.from(indices) : indices).buffer), { count: indices.length, type: 'SCALAR', componentType: small ? 5123 : 5125, target: 34963 }),
    }
  }

  glb(json) {
    const body = Buffer.concat(this.parts)
    const text = Buffer.from(JSON.stringify({ ...json, accessors: this.accessors, bufferViews: this.bufferViews, buffers: [{ byteLength: body.length }] }))
    const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
    const binChunk = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)])
    const header = Buffer.alloc(20)
    header.writeUInt32LE(0x46546c67, 0)
    header.writeUInt32LE(2, 4)
    header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8)
    header.writeUInt32LE(jsonChunk.length, 12)
    header.writeUInt32LE(0x4e4f534a, 16)
    const binHeader = Buffer.alloc(8)
    binHeader.writeUInt32LE(binChunk.length, 0)
    binHeader.writeUInt32LE(0x004e4942, 4)
    return Buffer.concat([header, jsonChunk, binHeader, binChunk])
  }
}

// --- Los modelos ---

const models = new Map()
const put = (name, tris) => models.set(name, tris)
for (const [name, file] of [
  ['grass_2d', 'Grass_2_D_Singlesided_Color1.obj'],
  ['grass_2a', 'Grass_2_A_Singlesided_Color1.obj'],
  ['grass_2c', 'Grass_2_C_Singlesided_Color1.obj'],
]) {
  put(name, prepare(await load(SRC, file), GREEN_HEIGHT))
}
const cover = await load(SRC, 'Grass_1_C_Singlesided_Color1.obj')
put('forest_cover', prepare(cover.map((t) => ({ ...t, color: purple(t.color) })), COVER_HEIGHT))

const writer = new Writer()
const meshes = []
const nodes = []
for (const [name, tris] of models) {
  const mesh = indexed(tris)
  const primitive = writer.mesh(mesh)
  meshes.push({ name, primitives: [{ attributes: primitive.attributes, indices: primitive.indices, material: 0 }] })
  nodes.push({ name, mesh: meshes.length - 1 })
}

const glb = writer.glb({
  asset: { version: '2.0', generator: 'muck-web scripts/build-grass.mjs' },
  scene: 0,
  scenes: [{ nodes: nodes.map((_, i) => i) }],
  nodes,
  meshes,
  materials: [{ name: 'nature', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }],
})
writeFileSync(OUT, glb)
console.log(`${OUT}: ${(glb.length / 1024).toFixed(1)} KB, ${models.size} piezas`)
