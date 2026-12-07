import { ingredients, portion, recipes, recipeLayers, totalVolume, vessels, type Ingredient, type Layer, type Recipe } from './recipes'

type TrainerState = {
  queue: Recipe[]
  index: number
  layers: Layer[]
  full: boolean
  usedHint: boolean
  result: { reason: string | null } | null
  attempts: number
  correct: number
}

type Action =
  | { type: 'add'; ingredient: Ingredient }
  | { type: 'clear' | 'submit' | 'hint' }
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
  return { queue: shuffleOrders(), index: 0, layers: [], full: false, usedHint: false, result: null, attempts: 0, correct: 0 }
}

function mismatch(recipe: Recipe, layers: Layer[]) {
  for (const step of recipe.steps) {
    const actual = layers.filter(layer => layer.ingredient === step.ingredient).length
    if (actual !== step.portions) {
      return `${ingredients[step.ingredient].name}: ${actual} из ${step.portions} ${step.ingredient === 'syrup' ? 'нажатий' : 'порций'}.`
    }
  }

  const extra = layers.find(layer => !recipe.steps.some(step => step.ingredient === layer.ingredient))
  if (extra) return `Лишний ингредиент — ${ingredients[extra.ingredient].name.toLowerCase()}.`

  const expected = recipeLayers(recipe)
  const index = expected.findIndex((layer, position) => layer.ingredient !== layers[position].ingredient)
  if (index >= 0) {
    const name = ingredients[expected[index].ingredient].name.toLowerCase()
    return index === 0 ? `Первый ингредиент — ${name}.` : `На шаге ${index + 1} нужен ингредиент «${name}».`
  }
  return null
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
      const reason = mismatch(recipe, state.layers)
      return {
        ...state, full: false, result: { reason }, attempts: state.attempts + Number(!state.usedHint),
        correct: state.correct + Number(!state.usedHint && reason === null),
      }
    }
    case 'next':
      return state
  }
}
