import { describe, expect, it } from 'vitest'
import { ENEMY_DEFS, enemyScale, STEP, type EnemyType } from '../sim/constants'
import type { SimEvent, TargetRef } from '../sim/events'
import type { ItemId } from '../sim/inventory'
import type { PropKind } from '../sim/props'
import {
  ENEMY_STEP_GAIN,
  ENEMY_STEP_HEARING,
  ENEMY_STEP_SOFT,
  ENEMY_SWIM_GAIN,
  ENEMY_STEPS_PER_FRAME,
  enemyStepVolume,
  GameAudio,
  GROWL_DISTANCE,
  REMOTE_DEATH_GAIN,
  REMOTE_HEARING,
  listenerFor,
  STRIDE,
  type EnemySoundInfo,
  type EnemyWalker,
  type RemoteWalker,
} from './gameAudio'
import { spatialize, volumeToGain, type PlayOptions, type SoundName } from './sound'

function setup() {
  const played: { name: SoundName; options?: PlayOptions }[] = []
  const audio = new GameAudio({ play: (name, options) => void played.push({ name, options }) }, () => 0.5)
  const player = { pos: { x: 0, z: 0 }, vel: { y: 0 }, yaw: 0, grounded: true, inWater: false, floating: false }
  const names = () => played.map((p) => p.name)
  return { audio, player, played, names }
}

describe('sonido', () => {
  it('el volumen va al cuadrado y se recorta a [0, 1]', () => {
    expect(volumeToGain(0)).toBe(0)
    expect(volumeToGain(0.5)).toBe(0.25)
    expect(volumeToGain(1)).toBe(1)
    expect(volumeToGain(2)).toBe(1)
    expect(volumeToGain(-1)).toBe(0)
  })

  it('una fuente a la derecha suena por la derecha y más bajo cuanto más lejos', () => {
    // yaw 0 mira a -Z, así que +X queda a la derecha.
    const right = spatialize(5, 0, 0, 20)
    const left = spatialize(-5, 0, 0, 20)
    const ahead = spatialize(0, -5, 0, 20)
    expect(right.pan).toBeGreaterThan(0.5)
    expect(left.pan).toBeLessThan(-0.5)
    expect(Math.abs(ahead.pan)).toBeLessThan(1e-9)
    expect(spatialize(10, 0, 0, 20).gain).toBeLessThan(right.gain)
    expect(spatialize(25, 0, 0, 20).gain).toBe(0)
    // Girado 180°, la derecha pasa a la izquierda.
    expect(spatialize(5, 0, Math.PI, 20).pan).toBeLessThan(-0.5)
  })

  it('un paso cada STRIDE metros andando, ninguno quieto', () => {
    const { audio, player, names } = setup()
    for (let i = 0; i < 60; i++) audio.step(STEP, player, [])
    expect(names()).toEqual([])
    // 10 m a 0,1 m por paso fijo.
    for (let i = 0; i < 100; i++) {
      player.pos.x += 0.1
      audio.step(STEP, player, [])
    }
    expect(names().filter((n) => n === 'step')).toHaveLength(Math.floor(10 / STRIDE))
  })

  it('en el agua los pasos chapotean y flotando no suenan', () => {
    const { audio, player, names } = setup()
    player.inWater = true
    for (let i = 0; i < 50; i++) {
      player.pos.x += 0.1
      audio.step(STEP, player, [])
    }
    expect(names()).toContain('stepWater')
    expect(names()).not.toContain('step')
    const before = names().length
    player.floating = true
    for (let i = 0; i < 50; i++) {
      player.pos.x += 0.1
      audio.step(STEP, player, [])
    }
    expect(names()).toHaveLength(before)
  })

  it('un teletransporte no cuenta como paso', () => {
    const { audio, player, names } = setup()
    audio.step(STEP, player, [])
    player.pos.x += 50
    audio.step(STEP, player, [])
    expect(names()).toEqual([])
  })

  it('saltar suena al despegar y al aterrizar, pero no un bache corto', () => {
    const { audio, player, names } = setup()
    audio.step(STEP, player, [])
    player.grounded = false
    player.vel.y = 7
    audio.step(STEP, player, [])
    expect(names()).toEqual(['jump'])
    player.vel.y = -3
    for (let i = 0; i < 30; i++) audio.step(STEP, player, [])
    player.grounded = true
    audio.step(STEP, player, [])
    expect(names()).toEqual(['jump', 'land'])
    // Caer de un escalón: un instante en el aire sin velocidad hacia arriba.
    player.grounded = false
    player.vel.y = -1
    audio.step(STEP, player, [])
    player.grounded = true
    audio.step(STEP, player, [])
    expect(names()).toEqual(['jump', 'land'])
  })

  it('los enemigos gruñen de vez en cuando, más bajo cuanto más lejos', () => {
    const { audio, player, played } = setup()
    for (let i = 0; i < 60 * 10; i++) audio.step(STEP, player, [{ pos: { x: 5, z: 0 } }])
    const growls = played.filter((p) => p.name === 'growl')
    expect(growls.length).toBeGreaterThanOrEqual(1)
    expect(growls.length).toBeLessThan(5)
    expect(growls[0].options!.pan).toBeGreaterThan(0)
    expect(growls[0].options!.gain).toBeCloseTo(spatialize(5, 0, 0, GROWL_DISTANCE).gain)
  })

  it('cada golpe suena según lo que golpea; si lo rompe o lo mata, solo la rotura o la muerte', () => {
    const { audio, names } = setup()
    const kinds: PropKind[] = ['tree', 'rock', 'bush']
    const propKind = (id: number) => kinds[id]
    const swing = (target: TargetRef | null, item: ItemId | null = null): SimEvent => ({ tick: 1, type: 'playerStrike', id: 0, item, target })
    const step = (...list: SimEvent[]) => audio.events(list, 0, propKind)
    // Al empezar el golpe, el aire; lo demás suena al pegar.
    step({ tick: 1, type: 'playerSwing', id: 0, item: null, target: null })
    step(swing({ kind: 'prop', id: 0 }), { tick: 1, type: 'propHit', id: 0, hp: 2, by: 0 })
    step(swing({ kind: 'prop', id: 0 }), { tick: 1, type: 'propDestroyed', id: 0, by: 0 })
    step(swing({ kind: 'prop', id: 1 }, 'wood_pickaxe'), { tick: 1, type: 'propHit', id: 1, hp: 2, by: 0 })
    step(swing({ kind: 'prop', id: 1 }, 'wood_pickaxe'), { tick: 1, type: 'propDestroyed', id: 1, by: 0 })
    step(swing({ kind: 'prop', id: 2 }), { tick: 1, type: 'berryTaken', id: 2, hp: 1, by: 0 })
    step(swing({ kind: 'prop', id: 2 }))
    step(swing({ kind: 'enemy', id: 0 }), { tick: 1, type: 'enemyHit', id: 0, hp: 3, kx: 1, kz: 0, by: 0, efficacy: 'normal' })
    step(swing({ kind: 'enemy', id: 0 }), { tick: 1, type: 'enemyDied', id: 0, by: 0 })
    expect(names()).toEqual(['swing', 'hitWood', 'breakWood', 'hitStone', 'breakStone', 'hitBush', 'pickup', 'hitBush', 'enemyHit', 'enemyDeath'])
  })

  it('el golpe a un enemigo lleva su tamaño y su textura, sin subir el volumen por ser grande', () => {
    const { audio, played } = setup()
    const info = (id: number): EnemySoundInfo => ({ type: id === 0 ? 'golem' : 'goblin' })
    const strike = (id: number): SimEvent[] => [
      { tick: 1, type: 'playerStrike', id: 0, item: 'stone_axe', target: { kind: 'enemy', id } },
      { tick: 1, type: 'enemyHit', id, hp: 3, kx: 1, kz: 0, by: 0, efficacy: 'normal' },
    ]
    audio.events(strike(0), 0, () => 'tree', info)
    audio.events(strike(1), 0, () => 'tree', info)
    const hits = played.filter((p) => p.name === 'enemyHit')
    expect(hits).toHaveLength(2)
    expect(hits[0].options!.weight).toBe(enemyScale('golem'))
    expect(hits[0].options!.texture).toBe('rock')
    expect(hits[1].options!.weight).toBe(enemyScale('goblin'))
    expect(hits[1].options!.texture).toBeUndefined()
    // El volumen no lo pone el tamaño: lo pone la escena (aquí, el golpe principal a ganancia por defecto).
    expect(hits[0].options!.gain ?? 1).toBe(hits[1].options!.gain ?? 1)
  })

  it('un espadazo a varios enemigos suena como mucho dos veces, y el secundario es el más grande', () => {
    const { audio, played } = setup()
    const types: EnemyType[] = ['goblin', 'dog', 'colossus', 'spirit']
    const info = (id: number): EnemySoundInfo => ({ type: types[id] })
    const events: SimEvent[] = [
      { tick: 1, type: 'playerStrike', id: 0, item: 'stone_sword', target: { kind: 'enemy', id: 0 } },
      ...types.map((_, id) => ({ tick: 1, type: 'enemyHit' as const, id, hp: 3, kx: 1, kz: 0, by: 0, efficacy: 'normal' as const })),
    ]
    audio.events(events, 0, () => 'tree', info)
    const hits = played.filter((p) => p.name === 'enemyHit')
    expect(hits).toHaveLength(2)
    expect(hits[1].options!.weight).toBe(enemyScale('colossus'))
    expect(hits[1].options!.gain).toBeLessThan(1)
  })

  it('eficaz y resistido se oyen como matiz, más bajo que el golpe', () => {
    const { audio, played, names } = setup()
    const info = (): EnemySoundInfo => ({ type: 'goblin' })
    const step = (efficacy: 'effective' | 'resisted') =>
      audio.events(
        [
          { tick: 1, type: 'playerStrike', id: 0, item: 'stone_sword', target: { kind: 'enemy', id: 0 } },
          { tick: 1, type: 'enemyHit', id: 0, hp: 3, kx: 1, kz: 0, by: 0, efficacy },
        ],
        0,
        () => 'tree',
        info,
      )
    step('effective')
    step('resisted')
    expect(names()).toEqual(['enemyHit', 'hitEffective', 'enemyHit', 'hitResisted'])
    expect(played[1].options!.gain).toBeLessThan(played[0].options!.gain ?? 1)
  })

  it('golpear algo que no se puede con lo que se lleva suena a clank (una roca a mano o con hacha)', () => {
    const { audio, names } = setup()
    const kinds: PropKind[] = ['tree', 'rock']
    const swing = (item: ItemId | null, id: number): SimEvent => ({ tick: 1, type: 'playerStrike', id: 0, item, target: { kind: 'prop', id } })
    for (const event of [swing(null, 1), swing('stone_axe', 1), swing('wood_pickaxe', 1), swing(null, 0)]) audio.events([event], 0, (id) => kinds[id])
    expect(names()).toEqual(['clank', 'clank', 'hitStone', 'hitWood'])
  })

  it('varias piezas recogidas en un paso suenan una vez; lo que hace otro jugador no suena como propio', () => {
    const { audio, names } = setup()
    const step = (...list: SimEvent[]) => audio.events(list, 0, () => 'tree')
    step({ tick: 1, type: 'pickupCollected', id: 0, by: 0 }, { tick: 1, type: 'pickupCollected', id: 1, by: 0 })
    expect(names()).toEqual(['pickup'])
    step(
      { tick: 2, type: 'pickupCollected', id: 2, by: 1 },
      { tick: 2, type: 'playerSwing', id: 1, item: null, target: null },
      { tick: 2, type: 'playerHurt', id: 1, dmg: 10 },
      { tick: 2, type: 'playerAte', id: 1, item: 'berry' },
    )
    expect(names()).toEqual(['pickup'])
  })

  it('daño, comer, fabricar, colocar una fogata y morir', () => {
    const { audio, names } = setup()
    audio.events(
      [
        { tick: 1, type: 'playerHurt', id: 0, dmg: 10 },
        { tick: 1, type: 'playerAte', id: 0, item: 'berry' },
        { tick: 1, type: 'playerCrafted', id: 0, recipe: 'stone_axe' },
        { tick: 1, type: 'structurePlaced', id: 0, kind: 'campfire', x: 0, y: 0, z: 0, rotY: 0, by: 0 },
        { tick: 1, type: 'playerPlaced', id: 0, item: 'campfire' },
        { tick: 1, type: 'playerDied', id: 0 },
      ],
      0,
      () => 'tree',
    )
    expect(names()).toEqual(['hurt', 'eat', 'craft', 'place', 'death'])
  })

  it('el aviso de un lanzamiento y las rocas: suenan al salir y al chocar con el mundo, no al dar a un jugador', () => {
    const { audio, names } = setup()
    const rock = { id: 0, kind: 'rock', x: 0, y: 0, z: 0 } as const
    audio.events(
      [
        { tick: 1, type: 'enemyCharge', id: 0, state: 'aim' },
        { tick: 1, type: 'projectileThrown', ...rock, vx: 1, vy: 1, vz: 1 },
        { tick: 1, type: 'projectileHit', ...rock, end: 'ground' },
        { tick: 1, type: 'projectileHit', ...rock, end: 'obstacle' },
        { tick: 1, type: 'projectileHit', ...rock, end: 'player' },
        { tick: 1, type: 'projectileHit', ...rock, end: 'expired' },
        // La lanza del trasgo sale como un golpe al aire; la roca del Lanzarrocas corta el aire.
        { tick: 1, type: 'projectileThrown', id: 1, kind: 'spear', x: 0, y: 0, z: 0, vx: 1, vy: 1, vz: 1 },
      ],
      0,
      () => 'tree',
    )
    expect(names()).toEqual(['growl', 'pierce', 'hitStone', 'hitStone', 'swing'])
  })

  it('el trasgo gigante: el pisotón retumba, la embestida suena al salir y al pararse según si pega, y la flecha suena a arco', () => {
    const { audio, names } = setup()
    const stomp: SimEvent = {
      tick: 1,
      type: 'hazardAdded',
      hazard: { id: 0, look: 'stomp', x: 0, z: 0, radius: 7, startTick: 1, hitTick: 1, endTick: 40, damage: 1, hit: [], ring: { speed: 12, width: 1.2 } },
    }
    const arrow = { id: 3, kind: 'arrow', x: 0, y: 0, z: 0 } as const
    audio.events([stomp], 0, () => 'tree')
    audio.events([{ tick: 2, type: 'enemyCharge', id: 7, state: 'rush' }], 0, () => 'tree')
    audio.events([{ tick: 3, type: 'enemyCharge', id: 7, state: 'dazed' }, { tick: 3, type: 'enemyAttack', id: 7, target: 0 }], 0, () => 'tree')
    audio.events([{ tick: 4, type: 'enemyCharge', id: 7, state: 'rush' }], 0, () => 'tree')
    audio.events([{ tick: 5, type: 'enemyCharge', id: 7, state: 'dazed' }], 0, () => 'tree')
    // Agotado tras otro ataque (sin embestir): no suena nada nuevo.
    audio.events([{ tick: 6, type: 'enemyCharge', id: 8, state: 'dazed' }], 0, () => 'tree')
    audio.events(
      [
        { tick: 7, type: 'projectileThrown', ...arrow, vx: 1, vy: 1, vz: 1 },
        { tick: 8, type: 'projectileHit', ...arrow, end: 'ground' },
      ],
      0,
      () => 'tree',
    )
    expect(names()).toEqual(['quake', 'rush', 'spearHit', 'rush', 'rushStop', 'arrowShot', 'arrowHit'])
  })

  it('una flecha que te aturde suena además a pitido; la de otro, no', () => {
    const { audio, names } = setup()
    audio.events([{ tick: 1, type: 'playerHurt', id: 0, dmg: 20, dazed: true }, { tick: 1, type: 'playerHurt', id: 1, dmg: 20, dazed: true }], 0, () => 'tree')
    expect(names()).toEqual(['hurt', 'daze'])
  })

  it('el golpe al suelo del Lanzarrocas suena al caer; los de luz y cristal del Coloso, no', () => {
    const { audio, names } = setup()
    const hazard = (look: 'rock' | 'light' | 'crystal'): SimEvent => ({
      tick: 1,
      type: 'hazardAdded',
      hazard: { id: 0, look, x: 0, z: 0, radius: 2, startTick: 1, hitTick: 1, endTick: 1, damage: 1, hit: [] },
    })
    audio.events([hazard('rock'), hazard('light'), hazard('crystal')], 0, () => 'tree')
    expect(names()).toEqual(['smash'])
  })

  it('el fuego del Guardián suena cuando pasa: el tajo y cada anillo al salir, los charcos una vez y el meteorito al caer', () => {
    const { audio, played } = setup()
    const hazard = (look: 'fire' | 'lava' | 'meteor', hitTick: number, ring = false): SimEvent => ({
      tick: 1,
      type: 'hazardAdded',
      hazard: { id: 0, look, x: 0, z: 0, radius: 2, startTick: 1, hitTick, endTick: hitTick, damage: 1, hit: [], ...(ring ? { ring: { speed: 8, width: 1.4 } } : {}) },
    })
    const after = (ticks: number) => expect.closeTo(ticks * STEP, 6)
    audio.events([hazard('fire', 1), hazard('fire', 1, true), hazard('fire', 46, true)], 0, () => 'tree')
    expect(played).toEqual([
      { name: 'lavaSlash', options: { delay: 0 } },
      { name: 'flameWave', options: { delay: 0 } },
      { name: 'flameWave', options: { delay: after(45) } },
    ])
    played.length = 0
    audio.events([hazard('lava', 49), hazard('lava', 49), hazard('lava', 49), hazard('meteor', 61)], 0, () => 'tree')
    expect(played).toEqual([
      { name: 'lavaHiss', options: { delay: 0 } },
      { name: 'lavaIgnite', options: { delay: after(48) } },
      { name: 'meteorFall', options: { delay: 0 } },
      { name: 'meteorCrash', options: { delay: after(60) } },
    ])
  })

  it('arder suena a chisporroteo, no a golpe; prender, a llamarada; y la furia de un jefe, en toda la isla', () => {
    const { audio, names } = setup()
    audio.events(
      [
        { tick: 1, type: 'playerHurt', id: 0, dmg: 80, ignited: true },
        { tick: 1, type: 'playerHurt', id: 0, dmg: 4, burning: true },
        { tick: 1, type: 'enemyFury', id: 3 },
      ],
      0,
      () => 'tree',
    )
    expect(names()).toEqual(['hurt', 'ignite', 'burnTick', 'fury'])
  })

  it('fabricar varias en un paso (Mayúsculas + clic) suena una vez; en el siguiente, otra', () => {
    const { audio, names } = setup()
    const crafted = (tick: number, id = 0): SimEvent => ({ tick, type: 'playerCrafted', id, recipe: 'wood_axe' })
    audio.events([crafted(1), crafted(1), crafted(1), crafted(1, 1), crafted(2)], 0, () => 'tree')
    expect(names()).toEqual(['craft', 'craft'])
  })
})

describe('sonido de los demás', () => {
  const listener = { x: 0, z: 0, yaw: 0 }
  const kinds: PropKind[] = ['tree', 'rock']

  it('cada evento suena donde pasa: por su lado, más bajo de lejos y nada fuera de su alcance', () => {
    const { audio, played } = setup()
    // El jugador 1 a 10 m a la derecha; el 2, a 25 m (fuera del alcance del daño, dentro del de los golpes).
    const where: Record<number, { x: number; z: number }> = { 1: { x: 10, z: 0 }, 2: { x: 25, z: 0 } }
    const locate = (e: SimEvent) => ('id' in e && e.type.startsWith('player') ? where[e.id] : 'by' in e ? where[e.by] : null)
    audio.remote(
      [
        { tick: 1, type: 'playerStrike', id: 1, item: null, target: { kind: 'prop', id: 0 } },
        { tick: 1, type: 'playerHurt', id: 2, dmg: 5 },
        { tick: 1, type: 'playerStrike', id: 2, item: 'stone_pickaxe', target: { kind: 'prop', id: 1 } },
        { tick: 1, type: 'propDestroyed', id: 1, by: 2 },
        { tick: 1, type: 'pickupCollected', id: 4, by: 1 },
      ],
      listener,
      locate,
      (id) => kinds[id],
    )
    expect(played.map((p) => p.name)).toEqual(['hitWood', 'breakStone'])
    expect(played[0].options!.gain).toBeCloseTo(spatialize(10, 0, 0, REMOTE_HEARING.hit).gain)
    expect(played[0].options!.pan).toBeGreaterThan(0.5)
    expect(played[1].options!.gain).toBeLessThan(played[0].options!.gain!)
  })

  it('las rocas suenan donde pasan', () => {
    const { audio, played } = setup()
    const rock = { id: 0, kind: 'rock', x: 10, y: 0, z: 0 } as const
    audio.remote(
      [
        { tick: 1, type: 'projectileThrown', ...rock, vx: 1, vy: 1, vz: 1 },
        { tick: 1, type: 'projectileHit', ...rock, end: 'ground' },
        { tick: 1, type: 'projectileHit', ...rock, end: 'player' },
      ],
      listener,
      (e) => (e.type === 'projectileThrown' || e.type === 'projectileHit' ? e : e.type === 'hazardAdded' ? e.hazard : null),
      (id) => kinds[id],
    )
    expect(played.map((p) => p.name)).toEqual(['pierce', 'hitStone'])
    expect(played[0].options!.pan).toBeGreaterThan(0.5)
  })

  it('el golpe al suelo de un Lanzarrocas suena donde cae', () => {
    const { audio, played } = setup()
    audio.remote(
      [{ tick: 1, type: 'hazardAdded', hazard: { id: 0, look: 'rock', x: -10, z: 0, radius: 2, startTick: 1, hitTick: 1, endTick: 1, damage: 1, hit: [] } }],
      listener,
      (e) => (e.type === 'hazardAdded' ? e.hazard : null),
      (id) => kinds[id],
    )
    expect(played.map((p) => p.name)).toEqual(['smash'])
    expect(played[0].options!.pan).toBeLessThan(-0.5)
  })

  it('un meteorito silba en toda la isla, y su impacto llega de su lado, sin dejar de oírse de lejos', () => {
    const { audio, played } = setup()
    audio.meteorIncoming()
    expect(played[0].name).toBe('meteorWhistle')
    audio.meteorLanded(10, 0, listener)
    audio.meteorLanded(500, 0, listener)
    const [near, far] = played.slice(1)
    expect([near.name, far.name]).toEqual(['meteorImpact', 'meteorImpact'])
    expect(near.options!.pan).toBeGreaterThan(0.5)
    expect(near.options!.gain).toBeGreaterThan(far.options!.gain!)
    expect(far.options!.gain).toBeGreaterThan(0)
  })

  it('el golpe de otro que no hace nada también suena a clank, en su sitio', () => {
    const { audio, played } = setup()
    audio.remote(
      [{ tick: 1, type: 'playerStrike', id: 1, item: 'wood', target: { kind: 'prop', id: 1 } }],
      listener,
      () => ({ x: -5, z: 0 }),
      (id) => kinds[id],
    )
    expect(played.map((p) => p.name)).toEqual(['clank'])
    expect(played[0].options!.pan).toBeLessThan(0)
  })

  it('lo que fabrica cada uno en un mismo paso suena una vez', () => {
    const { audio, played } = setup()
    const crafted = (tick: number, id: number): SimEvent => ({ tick, type: 'playerCrafted', id, recipe: 'wood_axe' })
    audio.remote([crafted(1, 1), crafted(1, 1), crafted(1, 2), crafted(2, 1), crafted(2, 1)], listener, () => ({ x: 1, z: 0 }), () => 'tree')
    expect(played.map((p) => p.name)).toEqual(['craft', 'craft', 'craft'])
  })

  it('la muerte de otro se oye siempre, aunque esté lejísimos', () => {
    const { audio, played } = setup()
    audio.remote([{ tick: 1, type: 'playerDied', id: 3 }], listener, () => ({ x: -500, z: 0 }), () => 'tree')
    expect(played).toEqual([{ name: 'death', options: { gain: REMOTE_DEATH_GAIN, pan: expect.any(Number) } }])
    expect(played[0].options!.pan).toBeLessThan(0)
  })

  it('pasos de cada uno por separado, solo andando por el suelo y hasta 15 m', () => {
    const { audio, played } = setup()
    const near: RemoteWalker = { id: 1, x: 5, z: 0, grounded: true, inWater: false, alive: true }
    const far: RemoteWalker = { id: 2, x: 40, z: 0, grounded: true, inWater: false, alive: true }
    const air: RemoteWalker = { id: 3, x: -5, z: 0, grounded: false, inWater: false, alive: true }
    for (let i = 0; i <= 100; i++) {
      audio.remoteSteps([near, far, air], listener)
      near.z += 0.1
      far.z += 0.1
      air.z += 0.1
    }
    expect(played.map((p) => p.name)).toEqual(Array(Math.floor(10 / STRIDE)).fill('step'))
    expect(played[0].options!.pan).toBeGreaterThan(0)
    // Un salto de 30 m (teletransporte) no es un paso.
    played.length = 0
    near.z += 30
    audio.remoteSteps([near], listener)
    expect(played).toEqual([])
  })
})

describe('pasos de los mobs', () => {
  const listener = { x: 0, z: 0, yaw: 0 }
  /** En tierra: `swimming` devuelve false y los pasos suenan a paso. */
  const land = () => false
  const mob = (id: number, type: EnemyType, x: number, alive = true): EnemyWalker => ({ id, type, pos: { x, z: 0 }, alive })
  /** Andar 0,1 m por llamada, como en las pruebas de los demás pasos. */
  const walk = (audio: GameAudio, mobs: EnemyWalker[], times: number, swimming = land) => {
    for (let i = 0; i < times; i++) {
      for (const e of mobs) e.pos.z += 0.1
      audio.enemySteps(mobs, listener, swimming)
    }
  }

  it('uno cada STRIDE por su escala, flojo y de su lado; quieto, ninguno', () => {
    const { audio, played } = setup()
    const goblin = mob(1, 'goblin', 4)
    audio.enemySteps([goblin], listener, land)
    expect(played).toEqual([])
    walk(audio, [goblin], 30)
    // 3 m andados con un paso de 2,1 × 1,25 m: uno, a los 2,7 m.
    expect(played.map((p) => p.name)).toEqual(['enemyStep'])
    expect(played[0].options!.gain).toBeCloseTo(enemyStepVolume(4, 2.7, 0, 'goblin').gain)
    expect(played[0].options!.pan).toBeGreaterThan(0.5)
    expect(played[0].options!.weight).toBe(ENEMY_DEFS.goblin.scale)
  })

  it('pegado con ganancia menor que la de un paso propio, y cae con la distancia hasta callarse en ENEMY_STEP_HEARING', () => {
    // El paso propio suena con ganancia 0,8–1. Lo que suena de verdad (efectos distintos) lo mide
    // scripts/measure-enemy-steps.mjs: trasgo a 0,8 m, −4 dB (−8 dB con paso alto a 300 Hz); a 10 m, −17 dB (−20 dB).
    expect(enemyStepVolume(0, 0, 0, 'goblin').gain).toBe(ENEMY_STEP_GAIN)
    expect(ENEMY_STEP_GAIN).toBeLessThan(0.8)
    const at = (d: number) => enemyStepVolume(d, 0, 0, 'goblin').gain
    expect(at(5)).toBeLessThan(at(1))
    expect(at(10)).toBeLessThan(at(5))
    // Más suave que el near² de los demás sonidos: a media distancia no desaparece.
    expect(at(10) / ENEMY_STEP_GAIN).toBeGreaterThan(spatialize(10, 0, 0, ENEMY_STEP_HEARING).gain)
    expect(at(ENEMY_STEP_HEARING)).toBe(0)
    expect(at(ENEMY_STEP_HEARING + 1)).toBe(0)
  })

  it('el peso es la escala visible: crece con el mob y con la Noche Eterna; el espíritu pisa más suave', () => {
    const weight = (type: EnemyType, look: 0 | 1 | 2 = 0) => enemyStepVolume(1, 0, 0, type, look).weight
    expect(weight('dog')).toBeLessThan(weight('goblin'))
    expect(weight('goblin')).toBeLessThan(weight('golem'))
    expect(weight('golem')).toBeLessThan(weight('colossus'))
    expect(weight('goblin', 1)).toBe(enemyScale('goblin', 1))
    expect(weight('goblin', 1)).toBeGreaterThan(weight('goblin'))
    expect(enemyStepVolume(1, 0, 0, 'spirit').gain).toBeCloseTo(enemyStepVolume(1, 0, 0, 'goblin').gain * ENEMY_STEP_SOFT.spirit!)
    expect(ENEMY_STEP_SOFT.spirit!).toBeLessThan(1)
  })

  it('un trasgo de la Noche Eterna da pasos más largos, como su tamaño', () => {
    const { audio, played } = setup()
    const big = { ...mob(1, 'goblin', 4), look: 1 as const }
    audio.enemySteps([big], listener, land)
    // 3 m: con la escala de siempre ya habría pisado (2,6 m); crecido, el paso es de 2,1 × 1,25 × 1,3 = 3,4 m.
    walk(audio, [big], 30)
    expect(played).toEqual([])
    walk(audio, [big], 6)
    expect(played.map((p) => p.options!.weight)).toEqual([enemyScale('goblin', 1)])
  })

  it('el oyente del espectador gira con su cámara, no con la mirada congelada del muerto', () => {
    const pos = { x: 3, z: 4 }
    expect(listenerFor(pos, 0.3, null)).toEqual({ x: 3, z: 4, yaw: 0.3 })
    expect(listenerFor(pos, 0.3, 2)).toEqual({ x: 3, z: 4, yaw: 2 })
    // Un mob a la derecha de la cámara del espectador suena a la derecha, aunque el muerto mirara al otro lado.
    const { audio, played } = setup()
    const goblin = mob(1, 'goblin', 0)
    goblin.pos.z = 4
    const heard = listenerFor({ x: 0, z: 0 }, Math.PI, -Math.PI / 2)
    audio.enemySteps([goblin], heard, land)
    for (let i = 0; i < 30; i++) {
      goblin.pos.x += 0.1
      audio.enemySteps([goblin], heard, land)
    }
    expect(played[0].options!.pan).toBeGreaterThan(0.5)
    // Con la mirada congelada (`look.yaw` = π), el mismo paso habría sonado a la izquierda.
    expect(enemyStepVolume(goblin.pos.x, goblin.pos.z, Math.PI, 'goblin').pan).toBeLessThan(0)
  })

  it('un mob grande da pasos más largos: los mismos 3 m no le llegan', () => {
    const { audio, played } = setup()
    const colossus = mob(1, 'colossus', 4)
    audio.enemySteps([colossus], listener, land)
    walk(audio, [colossus], 30)
    expect(ENEMY_DEFS.colossus.scale * STRIDE).toBeGreaterThan(3)
    expect(played).toEqual([])
  })

  it('con la manada encima suenan dos como mucho, los más cercanos', () => {
    const { audio, played } = setup()
    // Un paso de perro es de 2,1 × 0,72 m: andando 1,6 m de golpe, los tres pisan a la vez.
    const pack = [mob(1, 'dog', 2), mob(2, 'dog', 6), mob(3, 'dog', 12)]
    audio.enemySteps(pack, listener, land)
    for (const dog of pack) dog.pos.z += 1.6
    audio.enemySteps(pack, listener, land)
    expect(played.map((p) => p.name)).toEqual(Array(ENEMY_STEPS_PER_FRAME).fill('enemyStep'))
    // El lejano es el que se cae: los dos que suenan están más cerca que él.
    const far = enemyStepVolume(12, 1.6, 0, 'dog').gain
    for (const p of played) expect(p.options!.gain).toBeGreaterThan(far)
  })

  it('un muerto no anda y una corrección del servidor no es un paso', () => {
    const { audio, played } = setup()
    const dead = mob(1, 'goblin', 3, false)
    audio.enemySteps([dead], listener, land)
    walk(audio, [dead], 30)
    expect(played).toEqual([])

    const jumped = mob(2, 'goblin', 3)
    audio.enemySteps([jumped], listener, land)
    jumped.pos.z += 30
    audio.enemySteps([jumped], listener, land)
    expect(played).toEqual([])
    // Vuelve a donde estaba (otra corrección) y sigue andando: sus pasos vuelven.
    jumped.pos.z = 0
    audio.enemySteps([jumped], listener, land)
    walk(audio, [jumped], 30)
    expect(played.map((p) => p.name)).toEqual(['enemyStep'])
  })

  it('nadando chapotea en vez de pisar, y fuera de su alcance no suena', () => {
    const { audio, played } = setup()
    const swimmer = mob(1, 'goblin', 3)
    audio.enemySteps([swimmer], listener, () => true)
    walk(audio, [swimmer], 30, () => true)
    expect(played.map((p) => p.name)).toEqual(['stepWater'])
    // El chapoteo es el efecto del paso propio en el agua, que suena más: se baja para no pasar a los tuyos.
    expect(played[0].options!.gain).toBeCloseTo(enemyStepVolume(3, 3, 0, 'goblin').gain * ENEMY_SWIM_GAIN, 1)
    expect(played[0].options!.gain).toBeLessThan(ENEMY_STEP_GAIN * 0.5)

    played.length = 0
    const far = mob(2, 'goblin', ENEMY_STEP_HEARING + 4)
    audio.enemySteps([far], listener, land)
    walk(audio, [far], 40)
    expect(played).toEqual([])
  })
})

describe('silbido de las rocas', () => {
  const listener = { x: 0, z: 0, yaw: 0 }
  /** Un sonido falso que apunta cada silbido: sus ajustes y si se ha parado. */
  function setupLoops() {
    const loops: { sets: { gain: number; pan: number; pitch: number }[]; stopped: boolean }[] = []
    const audio = new GameAudio({
      play: () => {},
      whistle: () => {
        const loop = { sets: [] as { gain: number; pan: number; pitch: number }[], stopped: false }
        loops.push(loop)
        return { set: (gain, pan, pitch) => void loop.sets.push({ gain, pan, pitch }), stop: () => void (loop.stopped = true) }
      },
    })
    return { audio, loops }
  }
  /** Una roca en (x, z) que avanza `dx` por paso. */
  const rock = (id: number, x: number, z: number, dx = 0, kind: 'rock' | 'spear' = 'rock') => ({ id, kind, pos: { x, z }, prev: { x: x - dx, z } })

  it('una roca silba mientras vuela, desde su lado, y se calla al caer; las lanzas no', () => {
    const { audio, loops } = setupLoops()
    audio.flyby([rock(0, 10, 0), rock(1, 5, 0, 0, 'spear')], listener)
    expect(loops).toHaveLength(1)
    expect(loops[0].sets[0].pan).toBeGreaterThan(0.5)
    expect(loops[0].sets[0].gain).toBeCloseTo(spatialize(10, 0, 0, 45).gain)
    audio.flyby([rock(0, 10, 0)], listener)
    expect(loops).toHaveLength(1)
    audio.flyby([], listener)
    expect(loops[0].stopped).toBe(true)
  })

  it('más agudo si se acerca y más grave si se aleja', () => {
    const { audio, loops } = setupLoops()
    // A 10 m a la derecha: la primera viene hacia aquí (x baja) y la segunda se va.
    audio.flyby([rock(0, 10, 0, -30 * STEP), rock(1, 10, 0, 30 * STEP)], listener)
    expect(loops[0].sets[0].pitch).toBeGreaterThan(1)
    expect(loops[1].sets[0].pitch).toBeLessThan(1)
  })

  it('la flecha silba más aguda y más bajo que la roca', () => {
    const tones: number[] = []
    const sets: number[] = []
    const audio = new GameAudio({
      play: () => {},
      whistle: (tone = 1) => {
        tones.push(tone)
        return { set: (gain) => void sets.push(gain), stop: () => {} }
      },
    })
    audio.flyby([rock(0, 10, 0), { ...rock(1, 10, 0), kind: 'arrow' as const }], listener)
    expect(tones[1]).toBeGreaterThan(tones[0])
    expect(sets[1]).toBeLessThan(sets[0])
  })

  it('sin sonido todavía (antes del primer clic) no pasa nada', () => {
    const { audio } = setup()
    expect(() => audio.flyby([rock(0, 10, 0)], listener)).not.toThrow()
  })
})
