import { useEffect, useReducer, useRef, useState, type Dispatch, type TouchEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Store, LayoutDashboard, Bean, ChevronDown, Coffee, Droplet, GlassWater, Layers, Lightbulb, Milk, Snowflake, Users, UserRound } from 'lucide-react'
import { Bar, Glass } from './Glass'
import { categories, ingredients, milkOptions, recipes, recipeLayers, vessels, type Recipe } from './recipes'
import { initialTrainer, shuffleOrders, trainerReducer } from './trainer'
import { Account } from './Account'
import { Profile, Students } from './Profiles'
import { api, setSession, type User } from './api'
import { mismatch, type Mistake } from './check'
import { Admin } from './Admin'
import './styles.css'
import './admin.css'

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

const allTabs = [
  { id: 'overview', name: 'Обзор', Icon: LayoutDashboard },
  { id: 'people', name: 'Пользователи', Icon: Users },
  { id: 'cafes', name: 'Кофейни', Icon: Store },
  { id: 'courses', name: 'Курсы', Icon: Layers },
  { id: 'trainer', name: 'Тренажёр', Icon: Coffee },
  { id: 'students', name: 'Ученики', Icon: Users },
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
const ingredientButtons = Object.entries(controls) as [keyof typeof controls, (typeof controls)[keyof typeof controls]][]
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
      <a className="recipe-video" href={`./videos/${recipe.id}.mp4`} target="_blank" rel="noopener">
        Видео
      </a>
    </div>
  )
}

function Courses({ active }: { active: boolean }) {
  const [expanded, setExpanded] = useState(true)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <section hidden={!active}>
      <button className="catalog-toggle" aria-expanded={expanded} aria-controls="catalog"
        onClick={() => setExpanded(!expanded)}>
        <Layers size={19} aria-hidden="true" />
        <span>Тех карты</span>
        <ChevronDown size={17} aria-hidden="true" />
      </button>
      <div className="catalog" id="catalog" hidden={!expanded}>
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
    </section>
  )
}

type TrainerState = ReturnType<typeof initialTrainer>
type TrainerAction = Parameters<typeof trainerReducer>[1]

function Trainer({ state, dispatch, active, saved }: { saved:()=>void; state: TrainerState; dispatch: Dispatch<TrainerAction>; active: boolean }) {
  const [hint, setHint] = useState(false)
  const [milkMenu, setMilkMenu] = useState(false)
  const recipe = state.queue[state.index]
  const pending = useRef<string | null>(null)
  const [sending,setSending] = useState(false)
  const [error,setError] = useState('')
  const locked = state.result !== null || sending || !!error
  async function submit() {
    if (sending || state.result) return
    setMilkMenu(false)
    setSending(true)
    setError('')
    pending.current ??= crypto.randomUUID()
    const items = state.layers.map(layer=>layer.ingredient)
    try {
      const result = await api<{errors:Mistake[]}>('attempts',{
        id:pending.current,recipe:recipe.id,ingredients:items,usedHint:state.usedHint,
      })
      const reason = result.errors.map(e=>e.label+(e.expected ? ' ('+e.actual+' из '+e.expected+')':'')).join('. ')
      dispatch({type:'submit',reason:reason || null})
      pending.current = null
      saved()
    } catch(e) {
      const local = mismatch(recipe,items)
      setError((local.map(e=>e.label).join('. ') || 'Верно')+'. '+(e as Error).message)
    } finally {setSending(false)}
  }
  return (
    <section className="trainer" hidden={!active} aria-label="Приготовление заказа">
      <div className="order">
        <div><span>Заказ</span><h2>{recipe.name}</h2></div>
        <button className="hint-button" disabled={sending || !!error} aria-label="Техкарта заказа" aria-expanded={hint}
          aria-controls={hint ? 'order-recipe' : undefined} onClick={() => {
            if (!hint) dispatch({ type: 'hint' })
            setHint(!hint)
          }}>
          <Lightbulb size={20} aria-hidden="true" />
        </button>
      </div>
      {hint && <div className="hint-panel"><RecipeSteps recipe={recipe} id="order-recipe" /></div>}
      <Bar recipe={recipe} layers={state.layers} pouring={!locked} />
      <div className="trainer-message" role="status">
        {sending && 'Сохраняем…'}{error}
        {state.full && !sending && !error && 'Стакан полон'}
        {state.result && (
          <>
            <strong className={state.result.reason ? 'incorrect' : 'correct'}>{state.result.reason ? 'Неверно' : 'Верно'}</strong>
            {state.result.reason && <span>{state.result.reason}</span>}
          </>
        )}
        {state.usedHint && <span className="practice-note">С подсказкой · без зачёта</span>}
      </div>
      <div className="trainer-controls">
        <div className="ingredient-grid">
          {ingredientButtons.map(([ingredient, { name, Icon }]) => {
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
        {state.result ? (
          <button className="primary" onClick={() => {
            setHint(false)
            const queue = state.index === state.queue.length - 1 ? shuffleOrders(recipe) : undefined
            dispatch({ type: 'next', queue })
          }}>Следующий заказ</button>
        ) : (
          <button className="primary" disabled={!state.layers.length || sending} onClick={submit}>
            {error?'Повторить отправку':'Отдать'}
          </button>
        )}
      </div>
    </section>
  )
}

function App() {
  const [user,setUser] = useState<User|null>(null)
  const [notice,setNotice] = useState('')
  function logout(message='') {
    setSession('')
    setUser(null)
    setNotice(message)
    window.scrollTo(0,0)
  }
  useEffect(()=>{
    const expired = ()=>logout('Сессия истекла. Войдите снова.')
    window.addEventListener('session-ended',expired)
    return ()=>window.removeEventListener('session-ended',expired)
  },[])
  useEffect(() => {
    if (window.Telegram?.WebApp) {
      notifyTelegram()
      return
    }

    const sdk = document.getElementById('telegram-sdk')
    sdk?.addEventListener('load', notifyTelegram, { once: true })
    return () => sdk?.removeEventListener('load', notifyTelegram)
  }, [])

  return user?.name && (user.role!=='admin'||user.surname) ? <Workspace user={user} update={setUser} logout={()=>logout()}/>
    : <Account key={user?.id} notice={notice} user={user} update={setUser}/>
}

function Workspace({user,update,logout}:{user:User;update:(user:User)=>void;logout:()=>void}) {
  const admin = user.role==='admin'
  const tabs = allTabs.filter(t=> {
    if (t.id==='overview'||t.id==='people'||t.id==='cafes') return admin
    return !admin && (user.role==='mentor'||t.id!=='students')
  })
  const [editing,setEditing] = useState(false)
  const [revision,setRevision] = useState(0)
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>(tabs[0].id)
  const [trainer, dispatch] = useReducer(trainerReducer, undefined, initialTrainer)
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null)

  function changeTab(next: typeof tab) {
    if (next === tab) return
    setTab(next)
  }

  function startSwipe(event: TouchEvent) {
    if ((event.target as Element).closest('dialog,input,select')) {swipe.current=null;return}
    const touch = event.touches[0]
    swipe.current = event.touches.length === 1
      ? { id: touch.identifier, x: touch.clientX, y: touch.clientY }
      : null
  }

  function finishSwipe(event: TouchEvent) {
    const start = swipe.current
    swipe.current = null
    if (!start) return
    const touch = Array.from(event.changedTouches).find(item => item.identifier === start.id)
    if (!touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.5) return
    const index = tabs.findIndex(item => item.id === tab)
    const next = tabs[index + (dx < 0 ? 1 : -1)]
    if (next) changeTab(next.id)
  }

  useEffect(() => {
    if (window.scrollY > 0) window.scrollTo(0, 0)
  }, [tab])

  const editor = editing && <Account notice="" user={user} back={()=>setEditing(false)} update={value=>{update(value);setEditing(false)}}/>

  return (
    <>{editor}<div hidden={editing} className={`app app--${tab}`} onTouchStart={startSwipe} onTouchEnd={finishSwipe}
      onTouchCancel={() => { swipe.current = null }}>
      <header className="screen-header">
        <div className="brand"><Coffee size={17} aria-hidden="true" />ТЕМПЕР</div>
        {(!admin||tab==='overview') && <h1>{tabs.find(item => item.id === tab)?.name}</h1>}
      </header>
      <main>
        {admin ? <Admin user={user} logout={logout} tab={tab} cafes={()=>changeTab('cafes')}/> : <>
        <Courses active={tab === 'courses'} />
        <Trainer saved={()=>setRevision(v=>v+1)} state={trainer} dispatch={dispatch} active={tab === 'trainer'} />
        {tab === 'students' && <Students/>}
        {tab === 'profile' && <Profile revision={revision} user={user} edit={()=>setEditing(true)} logout={logout}/>}
        </>}
      </main>
      <nav style={{gridTemplateColumns:`repeat(${tabs.length}, minmax(0,1fr))`}} className="bottom-nav" aria-label="Разделы приложения">
        {tabs.map(({ id, name, Icon }) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => changeTab(id)}>
            <Icon size={21} strokeWidth={1.7} aria-hidden="true" />{name}
          </button>
        ))}
      </nav>
    </div></>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
