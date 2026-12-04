import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Enemies } from '../sim/enemies'
import { DAY_FRACTION } from '../sim/world/daycycle'
import { ENEMY_DEFS, ENEMY_TYPES, STEP } from '../sim/constants'
import { EnemyView } from './EnemyView'
import { buildTemplate, HITBOX_HEIGHT, type EnemyModelSource } from './enemyModels'

function setup() {
  const enemies = new Enemies([])
  const view = new EnemyView()
  const frame = (dt = STEP, alpha = 1) => view.update(dt, enemies.list, alpha)
  const model = () => view.group.children[0] as THREE.Group
  const body = () => model().children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  return { enemies, view, frame, model, body }
}

describe('EnemyView', () => {
  it('crea un modelo por enemigo, en su posición y mirando a donde mira', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    e.yaw = 1
    frame()
    expect(view.group.children).toHaveLength(1)
    expect(model().position.x).toBeCloseTo(10)
    expect(model().position.z).toBeCloseTo(20)
    expect(model().rotation.y).toBe(1)
    expect(model().scale.y).toBeCloseTo(ENEMY_DEFS.goblin.scale)
  })

  it('interpola entre el paso anterior y el actual', () => {
    const { enemies, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    e.pos.x = 11
    frame(0, 0.25)
    expect(model().position.x).toBeCloseTo(10.25)
  })

  it('al salir de la lista se desvanece encogiéndose y luego desaparece', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    enemies.hit(e, 100, { x: 0, z: 20 }, 0)
    frame(0.1)
    expect(view.group.children).toHaveLength(1)
    expect(model().scale.y).toBeLessThan(ENEMY_DEFS.goblin.scale)
    frame(0.3)
    expect(view.group.children).toHaveLength(0)
  })

  it('de día siguen ahí', () => {
    const { enemies, view, frame } = setup()
    enemies.spawnAt(10, 20)
    enemies.spawnAt(-10, 20)
    frame()
    enemies.step(STEP, [{ id: 0, pos: { x: 0, z: 0 }, alive: true }], DAY_FRACTION / 2, 1)
    frame(0.5)
    expect(view.group.children).toHaveLength(2)
  })

  it('un golpe que aguanta (sin empujón) no le corta el paso', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    view.present([{ type: 'enemyHit', id: e.id, hp: 4, kx: 0, kz: 0, by: 0, efficacy: 'normal' }])
    // Se mueve: bota al andar, porque no se ha aturdido.
    let highest = 0
    for (let i = 1; i <= 12; i++) {
      e.prev.x = e.pos.x
      e.pos.x += 0.1
      frame()
      highest = Math.max(highest, model().position.y)
    }
    expect(highest).toBeGreaterThan(model().position.y - 0.2)
    view.present([{ type: 'enemyHit', id: e.id, hp: 3, kx: 1, kz: 0, by: 0, efficacy: 'normal' }])
    expect(model()).toBeDefined()
  })

  it('cada tipo tiene su modelo, su escala y su color', () => {
    const { enemies, view, frame } = setup()
    for (const [i, type] of ENEMY_TYPES.entries()) enemies.spawnAt(i * 5, 0, type)
    frame()
    const models = view.group.children as THREE.Group[]
    ENEMY_TYPES.forEach((type, i) => expect(models[i].scale.y).toBeCloseTo(ENEMY_DEFS[type].scale))
    const colors = models.map((m) => (m.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.color.getHexString())
    expect(new Set(colors).size).toBe(ENEMY_TYPES.length)
  })

  it('el golpe no cambia el color, sea eficaz o resistido, ni al morir', () => {
    const { enemies, view, frame, body } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    const material = body().material
    for (const efficacy of ['normal', 'effective', 'resisted'] as const) {
      view.present([{ type: 'enemyHit', id: e.id, hp: 4, kx: 0, kz: 0, by: 0, efficacy }])
      frame(0)
      expect(body().material, efficacy).toBe(material)
    }
    view.present([{ type: 'enemyDied', id: e.id, by: 0 }])
    frame(0)
    expect(body().material).toBe(material)
  })

  it('antes de embestir se agacha y brilla, y embistiendo se inclina', () => {
    const { enemies, view, frame, model, body } = setup()
    const e = enemies.spawnAt(10, 20, 'giant')
    frame()
    const scale = model().scale.y
    view.present([{ type: 'enemyCharge', id: e.id, state: 'crouch' }])
    frame(0)
    expect(model().scale.y).toBeLessThan(scale)
    expect(body().material.emissive.getHexString()).toBe('ff3b2f')
    view.present([{ type: 'enemyCharge', id: e.id, state: 'rush' }])
    frame(0)
    expect(model().rotation.x).toBeGreaterThan(0)
    view.present([{ type: 'enemyCharge', id: e.id, state: 'idle' }])
    frame(0)
    expect(model().rotation.x).toBe(0)
    expect(model().scale.y).toBeCloseTo(scale)
  })

  it('antes de lanzar levanta la roca, se echa atrás y brilla; al soltarla ya no la lleva', () => {
    const { enemies, view, frame, model, body } = setup()
    const e = enemies.spawnAt(10, 20, 'thrower')
    frame()
    const hidden = () => model().children.filter((mesh) => !mesh.visible).length
    expect(hidden()).toBe(1)
    view.present([{ type: 'enemyCharge', id: e.id, state: 'aim' }])
    frame(0)
    expect(hidden()).toBe(0)
    expect(model().rotation.x).toBeLessThan(0)
    expect(body().material.emissive.getHexString()).toBe('ff3b2f')
    view.present([{ type: 'enemyCharge', id: e.id, state: 'idle' }])
    frame(0)
    expect(hidden()).toBe(1)
    expect(model().rotation.x).toBe(0)
  })

  it('todos siguen con su material propio aunque los golpeen', () => {
    const { enemies, view, frame } = setup()
    const a = enemies.spawnAt(10, 20)
    enemies.spawnAt(-10, 20)
    const c = enemies.spawnAt(0, 30)
    frame()
    const materials = view.group.children.map((m) => ((m as THREE.Group).children[0] as THREE.Mesh).material)
    expect(new Set(materials).size).toBe(1)
    view.present([{ type: 'enemyHit', id: a.id, hp: 4, kx: 1, kz: 0, by: 0, efficacy: 'normal' }, { type: 'enemyHit', id: c.id, hp: 4, kx: 1, kz: 0, by: 0, efficacy: 'resisted' }])
    frame(0.05)
    const after = view.group.children.map((m) => ((m as THREE.Group).children[0] as THREE.Mesh).material)
    for (const material of after) expect(material).toBe(materials[0])
  })

  it('al atacar se lanza hacia delante y vuelve', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    view.present([{ type: 'enemyAttack', id: e.id, target: 0 }])
    frame(0.1)
    // yaw 0: mira hacia +Z.
    expect(model().position.z).toBeGreaterThan(20.2)
    frame(0.2)
    expect(model().position.z).toBeCloseTo(20)
  })

  it('bota al andar, pero no quieto', () => {
    const { enemies, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    const ground = model().position.y
    for (let i = 0; i < 5; i++) frame()
    expect(model().position.y).toBe(ground)
    let bobbed = false
    for (let i = 0; i < 10; i++) {
      e.prev.x = e.pos.x
      e.pos.x += 0.08
      frame()
      bobbed ||= model().position.y > ground + 0.01
    }
    expect(bobbed).toBe(true)
  })

  it('reset quita los modelos sin desvanecerlos', () => {
    const { enemies, view, frame } = setup()
    enemies.spawnAt(10, 20)
    frame()
    enemies.reset()
    view.reset()
    expect(view.group.children).toHaveLength(0)
  })

  it('un golpe empuja el cuerpo y lo devuelve solo a su sitio', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    expect(model().position.x).toBeCloseTo(10)
    // La normal mira hacia quien golpea: con -x, el cuerpo sale hacia +x.
    view.struck(e.id, { nx: -1, nz: 0, tool: 'sword', efficacy: 'normal' })
    frame(0.05)
    expect(model().position.x).toBeGreaterThan(10.03)
    frame(0.2)
    expect(model().position.x).toBeCloseTo(10)
  })

  it('un jefe casi no se mueve y no se aplasta', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20, 'golem')
    const common = enemies.spawnAt(20, 20)
    frame()
    const squash = model().scale.clone()
    const commonModel = () => view.group.children[1] as THREE.Group
    view.struck(common.id, { nx: -1, nz: 0, tool: 'sword', efficacy: 'normal' })
    view.struck(e.id, { nx: -1, nz: 0, tool: 'sword', efficacy: 'normal' })
    frame(0.05)
    const pushed = model().position.x - 10
    const commonPushed = commonModel().position.x - 20
    expect(pushed).toBeGreaterThan(0)
    expect(pushed).toBeLessThan(commonPushed / 2)
    expect(model().scale.x).toBeCloseTo(squash.x)
    expect(model().scale.y).toBeCloseTo(squash.y)
    expect(commonModel().scale.y).toBeLessThan(squash.y)
  })

  it('el flinch no pisa la carga ni el aturdimiento', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20, 'giant')
    frame()
    view.present([{ type: 'enemyCharge', id: e.id, state: 'rush' }])
    frame(0)
    const lean = model().rotation.x
    expect(lean).toBeGreaterThan(0)
    view.struck(e.id, { nx: 0, nz: -1, tool: 'axe', efficacy: 'effective' })
    frame(0.03)
    frame(0.2)
    expect(model().rotation.x).toBeCloseTo(lean)
  })

  it('reset deja los flinches a cero', () => {
    const { enemies, view, frame, model } = setup()
    const e = enemies.spawnAt(10, 20)
    frame()
    view.struck(e.id, { nx: -1, nz: 0, tool: 'sword', efficacy: 'normal' })
    frame(0.05)
    view.reset()
    enemies.reset()
    enemies.spawnAt(10, 20)
    frame(0.05)
    expect(model().position.x).toBeCloseTo(10)
  })
})

describe('EnemyView con modelos', () => {
  /** Un modelo de mentira: una caja de 2 m por apariencia, y clips vacíos con los nombres de los de verdad. */
  function fakeSource(): EnemyModelSource & { asked: string[] } {
    const clip = (name: string, duration: number, extras: Record<string, number> = {}) => {
      const c = new THREE.AnimationClip(name, duration, [])
      c.userData = extras
      return c
    }
    const clips = [clip('Idle', 1), clip('Walk', 1), clip('Run', 1), clip('Sword_Slash', 1.2), clip('HitRecieve', 0.6), clip('Death', 1.5)]
    const asked: string[] = []
    return {
      asked,
      get(type, look) {
        asked.push(`${type}:${look}`)
        const scene = new THREE.Group()
        for (const v of ['base', 'noche']) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1).translate(0, 1, 0), new THREE.MeshStandardMaterial())
          mesh.name = `${v}__Cuerpo`
          scene.add(mesh)
        }
        return buildTemplate(scene, clips, look, (o) => o.clone())
      },
    }
  }

  it('en cuanto está el modelo lo pone, del alto de la hitbox, y deja el de cajas oculto para el raycast', () => {
    const source = fakeSource()
    const enemies = new Enemies([])
    const view = new EnemyView(source)
    const e = enemies.spawnAt(0, 0)
    e.look = 1
    view.update(STEP, enemies.list, 1)
    expect(source.asked).toEqual(['goblin:1'])
    const object = view.group.children[0] as THREE.Group
    const rig = object.children.find((c) => c.userData.enemyRig)!
    const visuals = object.children.filter((c) => c !== rig && !c.userData.shadowProxy)
    expect(visuals.every((c) => !c.visible)).toBe(true)
    expect(object.children[0].userData.enemy).toBe(e.id)
    // Solo las piezas de su apariencia.
    expect(rig.children.map((c) => c.name)).toEqual(['noche__Cuerpo'])
    expect(rig.scale.x).toBeCloseTo(HITBOX_HEIGHT / 2)
  })

  it('al morir enseña su muerte, se hunde y luego desaparece', () => {
    const enemies = new Enemies([])
    const view = new EnemyView(fakeSource())
    const e = enemies.spawnAt(0, 0)
    view.update(STEP, enemies.list, 1)
    enemies.hit(e, e.hp, { x: 1, z: 0 }, 0)
    view.update(STEP, enemies.list, 1)
    for (let t = 0; t < 1.5; t += STEP) view.update(STEP, enemies.list, 1)
    expect(view.group.children).toHaveLength(1)
    for (let t = 0; t < 1; t += STEP) view.update(STEP, enemies.list, 1)
    expect(view.group.children).toHaveLength(0)
  })
})
