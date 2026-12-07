import { recipes, recipeLayers, type Ingredient, type Layer } from './recipes'

type TrainerState = {
  order: number
  layers: Layer[]
  full: boolean
  result: 'correct' | 'incorrect' | null
  attempts: number
  correct: number
}

type Action =
  | { type: 'add'; ingredient: Ingredient }
  | { type: 'clear' | 'submit' | 'next' }

export const initialTrainer: TrainerState = {
  order: 0,
  layers: [],
  full: false,
  result: null,
  attempts: 0,
  correct: 0,
}

export function trainerReducer(state: TrainerState, action: Action): TrainerState {
  if (state.result) {
    if (action.type !== 'next') return state
    return { ...state, order: (state.order + 1) % recipes.length, layers: [], full: false, result: null }
  }

  const recipe = recipes[state.order]

  switch (action.type) {
    case 'add': {
      const volume = recipe.steps.find(step => step.ingredient === action.ingredient)?.volume ?? 10
      const occupied = state.layers.reduce((sum, layer) => sum + layer.volume, 0)
      if (occupied + volume > 100) return { ...state, full: true }
      return { ...state, full: false, layers: [...state.layers, { ingredient: action.ingredient, volume }] }
    }
    case 'clear':
      return { ...state, layers: [], full: false }
    case 'submit': {
      if (!state.layers.length) return state
      const expected = recipeLayers(recipe)
      const correct = expected.length === state.layers.length && expected.every((layer, index) => {
        const actual = state.layers[index]
        return layer.ingredient === actual.ingredient && layer.volume === actual.volume
      })
      return {
        ...state,
        full: false,
        result: correct ? 'correct' : 'incorrect',
        attempts: state.attempts + 1,
        correct: state.correct + Number(correct),
      }
    }
    case 'next':
      return state
  }
}
