import { useEffect, useReducer, useState, type Dispatch } from 'react'
import { createRoot } from 'react-dom/client'
import { Bean, ChevronDown, Coffee, Droplet, GlassWater, Layers, Lightbulb, Milk, Snowflake, UserRound } from 'lucide-react'
import { Bar, Glass } from './Glass'
import { categories, ingredients, milkOptions, recipes, recipeLayers, vessels, type Recipe } from './recipes'
import { initialTrainer, shuffleOrders, trainerReducer } from './trainer'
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
  if (app && (app.initData || (app.platform && app.platform !== 'unknown'))) app.ready()
}

const tabs = [
  { id: 'courses', name: 'Курсы', Icon: Layers },
  { id: 'trainer', name: 'Тренажер', Icon: Coffee },
  { id: 'profile', name: 'Профиль', Icon: UserRound },
] as const

const controls = {
  espresso: { name: 'Эспрессо', Icon: Bean },
  milk: { name: 'Молоко', Icon: Milk },
  syrup: { name: 'Сироп', Icon: Droplet },
  water: { name: 'Вода', Icon: GlassWater },
  chocolate: { name: 'Шоколад', Icon: Droplet },
  ice: { name: 'Лёд', Icon: Snowflake },
}
const categoryIds = Object.keys(categories) as (keyof typeof categories)[]

function RecipeSteps({ recipe, id }: { recipe: Recipe; id: string }) {
  return (
    <div className="recipe-details" id={id}>
      <p>{vessels[recipe.vessel].name} · {vessels[recipe.vessel].capacity} мл</p>
      <ol>
        {recipe.steps.map(step => (
          <li key={step.ingredient}>
            <strong>{ingredients[step.ingredient].name} <span>{step.portions > 1 ? `${step.portions} × ` : ''}{step.volume} мл</span></strong>
            <span>{step.instruction}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Courses({ active }: { active: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="catalog" hidden={!active}>
      {categoryIds.map(category => (
        <section className="category" key={category}>
          <h2>{categories[category].name}</h2>
          <div className="recipe-list">
            {recipes.filter(recipe => recipe.category === category).map(recipe => (
              <div className="recipe-item" key={recipe.id}>
                <button className="recipe-button" aria-expanded={open === recipe.id}
                  aria-controls={open === recipe.id ? `recipe-${recipe.id}` : undefined}
                  onClick={() => setOpen(open === recipe.id ? null : recipe.id)}>
                  <span className="drink-thumbnail"><Glass recipe={recipe} layers={recipeLayers(recipe)} miniature /></span>
                  <span className="recipe-title">
                    {recipe.name}
                    {recipe.training && <small>Учебная техкарта</small>}
                  </span>
                  <ChevronDown size={17} aria-hidden="true" />
                </button>
                {open === recipe.id && <RecipeSteps recipe={recipe} id={`recipe-${recipe.id}`} />}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

type TrainerState = ReturnType<typeof initialTrainer>
type TrainerAction = Parameters<typeof trainerReducer>[1]

function Trainer({ state, dispatch, active }: { state: TrainerState; dispatch: Dispatch<TrainerAction>; active: boolean }) {
  const [hint, setHint] = useState(false)
  const [milkMenu, setMilkMenu] = useState(false)
  const recipe = state.queue[state.index]
  const locked = state.result !== null
  return (
    <section className="trainer" hidden={!active} aria-label="Приготовление заказа">
      <div className="order">
        <div><span>Заказ</span><h2>{recipe.name}</h2></div>
        <button className="hint-button" aria-label="Техкарта заказа" aria-expanded={hint}
          aria-controls={hint ? 'order-recipe' : undefined} onClick={() => setHint(!hint)}>
          <Lightbulb size={20} aria-hidden="true" />
        </button>
      </div>
      {hint && <div className="hint-panel"><RecipeSteps recipe={recipe} id="order-recipe" /></div>}
      <Bar recipe={recipe} layers={state.layers} pouring={!locked} />
      <div className="trainer-message" role="status">
        {state.full && 'Стакан полон'}
        {state.result && (
          <>
            <strong className={state.result.reason ? 'incorrect' : 'correct'}>{state.result.reason ? 'Неверно' : 'Верно'}</strong>
            {state.result.reason && <span>{state.result.reason}</span>}
          </>
        )}
      </div>
      <div className="trainer-controls">
        <div className="ingredient-grid">
          {categories[recipe.category].controls.map(ingredient => {
            const { name, Icon } = controls[ingredient]
            return (
              <div className="ingredient-control" key={ingredient}>
                <button className={`ingredient ingredient--${ingredient}`} disabled={locked}
                  {...(ingredient === 'milk' ? { 'aria-expanded': milkMenu, 'aria-controls': milkMenu ? 'milk-options' : undefined } : {})}
                  onClick={() => {
                    if (ingredient === 'milk') {
                      setMilkMenu(!milkMenu)
                    } else {
                      setMilkMenu(false)
                      dispatch({ type: 'add', ingredient })
                    }
                  }}>
                  <Icon size={18} aria-hidden="true" />{name}
                </button>
                {ingredient === 'milk' && milkMenu && (
                  <div className="milk-options" id="milk-options" aria-label="Варианты молока">
                    {milkOptions.map(option => (
                      <button key={option} onClick={() => {
                        dispatch({ type: 'add', ingredient: option })
                        setMilkMenu(false)
                      }}>{ingredients[option].name}</button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <button className="clear-button" disabled={!state.layers.length || locked}
          onClick={() => { setMilkMenu(false); dispatch({ type: 'clear' }) }}>Очистить стакан</button>
        {locked ? (
          <button className="primary" onClick={() => {
            setHint(false)
            const queue = state.index === state.queue.length - 1 ? shuffleOrders(recipe) : undefined
            dispatch({ type: 'next', queue })
          }}>Следующий заказ</button>
        ) : (
          <button className="primary" disabled={!state.layers.length} onClick={() => {
            setMilkMenu(false)
            dispatch({ type: 'submit' })
          }}>Отдать</button>
        )}
      </div>
    </section>
  )
}

function Profile({ correct, attempts }: { correct: number; attempts: number }) {
  return (
    <section className="profile" aria-label="Статистика бариста">
      <div className="profile-mark"><UserRound size={32} strokeWidth={1.4} aria-hidden="true" /></div>
      <h2>Бариста на обучении</h2>
      <div className="stats">
        <h3>Точность</h3>
        {attempts ? (
          <>
            <strong>{Math.round(correct / attempts * 100)}<small>%</small></strong>
            <p>{correct} из {attempts} верно</p>
          </>
        ) : <p>Пока нет попыток</p>}
      </div>
    </section>
  )
}

function App() {
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('courses')
  const [trainer, dispatch] = useReducer(trainerReducer, undefined, initialTrainer)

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
    <div className={`app app--${tab}`}>
      <header className="screen-header">
        <div className="brand"><Coffee size={17} aria-hidden="true" />ТЕМПЕР</div>
        <h1>{tabs.find(item => item.id === tab)?.name}</h1>
      </header>
      <main>
        <Courses active={tab === 'courses'} />
        <Trainer state={trainer} dispatch={dispatch} active={tab === 'trainer'} />
        {tab === 'profile' && <Profile attempts={trainer.attempts} correct={trainer.correct} />}
      </main>
      <nav className="bottom-nav" aria-label="Разделы приложения">
        {tabs.map(({ id, name, Icon }) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon size={21} strokeWidth={1.7} aria-hidden="true" />{name}
          </button>
        ))}
      </nav>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
