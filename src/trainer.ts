import { portion, recipes, totalVolume, vessels, type Ingredient, type Layer, type Recipe } from './recipes'

type TrainerState = {
  queue: Recipe[]
  index: number
  layers: Layer[]
  full: boolean
  usedHint: boolean
  result: { reason: string | null } | null
}

type Action =
  | { type: 'add'; ingredient: Ingredient }
  | { type: 'clear' | 'hint' }
  | { type: 'submit'; reason: string | null }
  | { type: 'next'; queue?: Recipe[] }

export function shuffleOrders(previous?: Recipe): Recipe[] {
  const queue = [...recipes]
  for (let index = queue.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1))
    ;[queue[index], queue[other]] = [queue[other], queue[index]]
  }
  if (queue[0] === previous) queue.push(queue.shift()!)
  return queue
}

export function initialTrainer(): TrainerState {
  return { queue: shuffleOrders(), index: 0, layers: [], full: false, usedHint: false, result: null }
}

export function trainerReducer(state: TrainerState, action: Action): TrainerState {
  if (state.result) {
    if (action.type !== 'next') return state
    if (!action.queue && state.index + 1 === state.queue.length) return state
    return {
      ...state, queue: action.queue ?? state.queue, index: action.queue ? 0 : state.index + 1,
      layers: [], full: false, usedHint: false, result: null,
    }
  }

  const recipe = state.queue[state.index]
  switch (action.type) {
    case 'hint':
      return state.usedHint ? state : { ...state, usedHint: true }
    case 'add': {
      const volume = portion(recipe, action.ingredient)
      if (totalVolume(state.layers) + volume > vessels[recipe.vessel].capacity) return { ...state, full: true }
      return { ...state, full: false, layers: [...state.layers, { ingredient: action.ingredient, volume }] }
    }
    case 'clear':
      return { ...state, layers: [], full: false }
    case 'submit': {
      if (!state.layers.length) return state
      return { ...state, full: false, result: { reason: action.reason } }
    }
    case 'next':
      return state
  }
}
