import type * as THREE from 'three'

/**
 * Las piezas de los modelos de naturaleza, por nombre:
 * `tree_trunk_0`, `rock_2`, `grass_2d`… y, de las grandes, su versión para lejos (`<nombre>_far`).
 *
 * `nature.glb` trae los modelos de Quaternius (scripts/build-nature.mjs) y `grass.glb` el césped de KayKit
 * (scripts/build-grass.mjs). Se cargan por separado para poder rehacer el césped sin tocar el resto.
 */
export type NatureModels = ReadonlyMap<string, THREE.BufferGeometry>

/** Descarga los modelos; si el césped falla, se sigue con el resto. */
export async function loadNature(): Promise<NatureModels> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const models = new Map<string, THREE.BufferGeometry>()
  const load = async (file: string) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/nature/${file}`)
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh) models.set(mesh.name || object.name, mesh.geometry)
    })
  }
  await load('nature.glb')
  // El césped es opcional: si falta el archivo, el resto sigue viéndose.
  await load('grass.glb').catch(() => {})
  return models
}
