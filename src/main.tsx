import { useEffect, useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bean, ChevronRight, CupSoda, Droplet, Layers, Lightbulb, Milk, UserRound } from 'lucide-react'
import { ingredients, recipes, recipeLayers, type Ingredient, type Layer, type Recipe } from './recipes'
import { initialTrainer, trainerReducer } from './trainer'
import './styles.css'

declare global {
  interface Window {
    Telegram?: {
      WebApp?: { platform: string; initData: string; ready: () => void }
    }
  }
}

function notifyTelegram() {
  const app = window.Telegram?.WebApp
  if (app && (app.initData || (app.platform && app.platform !== 'unknown'))) {
    app.ready()
  }
}

const tabs = [
  { id: 'courses', name: 'Курсы', Icon: Layers },
  { id: 'trainer', name: 'Тренажер', Icon: CupSoda },
  { id: 'profile', name: 'Профиль', Icon: UserRound },
] as const

const ingredientIcons = { espresso: Bean, milk: Droplet, syrup: Milk, water: Droplet }
const ingredientOrder = Object.keys(ingredients) as Ingredient[]

function Glass({ layers, decorative = false }: { layers: Layer[]; decorative?: boolean }) {
  const description = layers.length
    ? 'Слои снизу вверх: ' + layers.map(layer => `${ingredients[layer.ingredient].name} ${layer.volume}%`).join(', ')
    : 'Стакан пуст'
  return (
    <div className="glass" role={decorative ? undefined : 'img'} aria-hidden={decorative || undefined} aria-label={decorative ? undefined : description}>
      <div className="glass-body">
        <div className="glass-fill">
          {layers.map(({ ingredient, volume }, index) => (
            <div key={index} className="liquid" style={{ height: `${volume}%`, backgroundColor: ingredients[ingredient].color }} />
          ))}
        </div>
      </div>
      <div className="glass-rim" />
    </div>
  )
}

function RecipeCard({ recipe, id }: { recipe: Recipe; id: string }) {
  return (
    <section className="recipe-card" id={id} aria-label={recipe.name}>
      <div className="recipe-cup" aria-hidden="true">
        <Glass layers={recipeLayers(recipe)} decorative />
      </div>
      <div>
        <h3>{recipe.name}</h3>
        <ol>
          {recipe.steps.map(step => <li key={step.ingredient}>{step.instruction}</li>)}
        </ol>
      </div>
    </section>
  )
}

function Courses({ open, onToggle }: { open: number | null; onToggle: (index: number) => void }) {
  return (
    <section aria-labelledby="tech-cards">
      <h2 id="tech-cards">Техкарты</h2>
      <div className="course-list">
        {recipes.map((recipe, index) => (
          <button key={recipe.name} className="course-button" aria-expanded={open === index}
            aria-controls={open === index ? 'course-recipe' : undefined} onClick={() => onToggle(index)}>
            {recipe.name}<ChevronRight aria-hidden="true" size={22} />
          </button>
        ))}
      </div>
      {open !== null && <RecipeCard recipe={recipes[open]} id="course-recipe" />}
    </section>
  )
}

function Trainer({ state, dispatch, hint, toggleHint }: {
  state: Parameters<typeof trainerReducer>[0]
  dispatch: React.Dispatch<Parameters<typeof trainerReducer>[1]>
  hint: boolean
  toggleHint: () => void
}) {
  const recipe = recipes[state.order]
  return (
    <section className="trainer" aria-label="Приготовление заказа">
      <div className="order">
        <div>
          <span>Заказ</span>
          <h2>{recipe.name}</h2>
        </div>
        <button className="hint-button" aria-label="Техкарта заказа" aria-expanded={hint}
          aria-controls={hint ? 'order-recipe' : undefined} onClick={toggleHint}>
          <Lightbulb size={22} aria-hidden="true" />
        </button>
      </div>
      {hint && <RecipeCard recipe={recipe} id="order-recipe" />}
      <div className="glass-stage">
        <Glass layers={state.layers} />
        <div className="drip-tray" aria-hidden="true" />
      </div>
      <div className="trainer-message" role="status">
        {state.full && 'Стакан полон'}
        {state.result === 'correct' && <strong className="correct">Верно</strong>}
        {state.result === 'incorrect' && <strong>Неверно</strong>}
      </div>
      <div className="ingredient-grid">
        {ingredientOrder.map(ingredient => {
          const Icon = ingredientIcons[ingredient]
          return (
            <button key={ingredient} className={ingredient} disabled={state.result !== null}
              onClick={() => dispatch({ type: 'add', ingredient })}>
              <Icon size={22} aria-hidden="true" />{ingredients[ingredient].name}
            </button>
          )
        })}
      </div>
      <button className="clear-button" disabled={!state.layers.length || state.result !== null}
        onClick={() => dispatch({ type: 'clear' })}>Очистить стакан</button>
      {state.result ? (
        <button className="primary" onClick={() => {
          dispatch({ type: 'next' })
          if (hint) toggleHint()
        }}>Следующий заказ</button>
      ) : (
        <button className="primary" disabled={!state.layers.length} onClick={() => dispatch({ type: 'submit' })}>Отдать</button>
      )}
    </section>
  )
}

function Profile({ correct, attempts }: { correct: number; attempts: number }) {
  return (
    <section className="profile" aria-label="Статистика бариста">
      <h2 className="wordmark">ТЕМПЕР</h2>
      <p className="profile-role">Бариста на обучении</p>
      <div className="stats">
        {attempts ? (
          <>
            <div className="stats-line">
              <strong>{Math.round(correct / attempts * 100)}%</strong>
              <span>Правильно собранных напитков</span>
            </div>
            <p>{correct} из {attempts} верно</p>
          </>
        ) : <p>Пока нет попыток</p>}
      </div>
    </section>
  )
}

function App() {
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('courses')
  const [openRecipe, setOpenRecipe] = useState<number | null>(null)
  const [hint, setHint] = useState(false)
  const [trainer, dispatch] = useReducer(trainerReducer, initialTrainer)

  useEffect(() => {
    if (window.Telegram?.WebApp) {
      notifyTelegram()
      return
    }

    const sdk = document.getElementById('telegram-sdk')
    sdk?.addEventListener('load', notifyTelegram, { once: true })
    return () => sdk?.removeEventListener('load', notifyTelegram)
  }, [])

  return (
    <div className="app">
      <header className="screen-header">
        <h1>{tabs.find(item => item.id === tab)?.name}</h1>
      </header>
      <main>
        {tab === 'courses' && <Courses open={openRecipe} onToggle={index => setOpenRecipe(openRecipe === index ? null : index)} />}
        {tab === 'trainer' && <Trainer state={trainer} dispatch={dispatch} hint={hint} toggleHint={() => setHint(value => !value)} />}
        {tab === 'profile' && <Profile attempts={trainer.attempts} correct={trainer.correct} />}
      </main>
      <nav className="bottom-nav" aria-label="Разделы приложения">
        {tabs.map(({ id, name, Icon }) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon size={23} strokeWidth={1.7} aria-hidden="true" />
            {name}
          </button>
        ))}
      </nav>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
