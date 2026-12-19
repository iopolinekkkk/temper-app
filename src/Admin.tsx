import { Sheet } from './Sheet'
import {
  Assignments,
  CafeSelect,
  DirectoryContext,
  cafeName,
  fullName,
  type Cafe,
  type Employee,
  CafeList,
  CafeCard,
  Filters,
  SearchBox,
  byRole,
  matches,
} from './Cafes'
import { useContext, useState, useLayoutEffect, type ReactNode, type FormEvent } from 'react'
import {
  ChevronRight,
  Plus,
  Ellipsis,
  Eye,
  EyeOff,
  ChevronLeft,
  Users,
  KeyRound,
  LogOut,
  UserRound,
} from 'lucide-react'
import { api, type User } from './api'
import { Remote, Statistics, percent, type Stats } from './Profiles'

type Role = 'student' | 'mentor'
type Detail = Employee & Stats & { mentor_id: string | null; students: Employee[] }
type Overview = Stats & { students: number; mentors: number; active: number; cafes: number }
const label = { student: 'Стажёр', mentor: 'Наставник' }
const base = 'admin/users'
const titles = {
  create: 'Новый сотрудник',
  edit: 'Изменить данные',
  assign: 'Назначить наставника',
  password: 'Сбросить пароль',
  role: 'Изменить роль',
  delete: 'Удалить аккаунт',
  own: 'Сменить пароль',
  menu: 'Управление',
  move: 'Назначить кофейню',
  trainees: 'Назначить стажёров',
}
type Action = keyof typeof titles
function Secret({ name, text }: { name: string; text: string }) {
  const [show, toggle] = useState(false)
  const Icon = show ? EyeOff : Eye
  return (
    <div className="secret">
      <label>
        {text}
        <input
          type={show ? 'text' : 'password'}
          required
          maxLength={256}
          name={name}
          autoComplete={name === 'current' ? 'current-password' : 'new-password'}
        />
      </label>
      <button
        type="button"
        className="square"
        onClick={() => toggle(!show)}
        aria-label={show ? 'Скрыть пароль' : 'Показать пароль'}
      >
        <Icon size={18} />
      </button>
    </div>
  )
}

function Controls({
  target,
  rows,
  initial,
  close,
  done,
}: {
  target?: Detail
  rows: Employee[]
  initial: Action
  close: () => void
  done: (deleted?: boolean) => void
}) {
  const [action, setAction] = useState(initial)
  const [role, setRole] = useState<Role>('student')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { cafes, conflict } = useContext(DirectoryContext)
  const [cafeId, setCafeId] = useState(target?.cafe_id ?? '')
  if (action === 'move' && target) return <Assignments rows={rows} person={target} close={close} done={done} />
  if (action === 'trainees' && target) return <Assignments rows={rows} mentor={target} close={close} done={done} />
  const student = target?.role === 'student'
  const next = student ? 'mentor' : 'student'
  const personal = action === 'edit' || action === 'create'
  const resetting = action === 'own' || action === 'password'
  const menu: Action[] = ['edit', 'move', student ? 'assign' : 'trainees', 'role', 'password', 'delete']
  const title = (key: Action) =>
    key === 'move' && target?.cafe_id
      ? 'Сменить или убрать кофейню'
      : key === 'assign' && target?.mentor_id
        ? 'Сменить или открепить наставника'
        : titles[key]
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(e.currentTarget))
    if (resetting && values.password !== values.repeat) {
      setError('Пароли не совпадают')
      return
    }
    delete values.repeat
    setBusy(true)
    setError('')
    try {
      const path = target ? base + '/' + target.id : action === 'own' ? 'admin/password' : base
      const body: Record<string, unknown> = { ...values }
      if (target) {
        body.action = action
        body.version = target.version
      }
      if (action === 'create') body.cafeId = cafeId || null
      if (action === 'create') body.role = role
      if (action === 'role') body.role = next
      if (action === 'delete') body.role = target?.role
      if (body.mentorId === '') body.mentorId = null
      await api(path, body)
      done(action === 'delete')
    } catch (e) {
      if ((e as { status?: number }).status === 409 && (e as Error).message !== 'Логин уже занят') {
        conflict((e as Error).message)
        return
      }
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Sheet
      title={title(action)}
      close={() => {
        if (!busy) close()
      }}
    >
      {target && (
        <p className="identity">
          {fullName(target)} · {target.login}
        </p>
      )}
      {action === 'menu' ? (
        menu.map((k) => (
          <button className={'menu-item ' + k} key={k} onClick={() => setAction(k)}>
            {title(k)}
            <ChevronRight size={17} />
          </button>
        ))
      ) : (
        <form onSubmit={submit}>
          {personal && (
            <>
              <label>
                Имя
                <input name="name" required maxLength={64} defaultValue={target?.name ?? ''} />
              </label>
              <label>
                Фамилия
                <input name="surname" required maxLength={64} defaultValue={target?.surname ?? ''} />
              </label>
              <label>
                Логин
                <input
                  name="login"
                  autoCapitalize="none"
                  autoComplete="off"
                  required
                  maxLength={64}
                  defaultValue={target?.login}
                />
              </label>
            </>
          )}
          {action === 'create' && (
            <>
              <Secret name="password" text="Пароль" />
              <fieldset>
                <legend>Роль</legend>
                <div className="segmented">
                  {(['student', 'mentor'] as const).map((r) => (
                    <button type="button" key={r} aria-pressed={role === r} onClick={() => setRole(r)}>
                      {label[r]}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label>
                Кофейня
                <CafeSelect value={cafeId} set={setCafeId} />
              </label>
            </>
          )}
          {(action === 'assign' || (action === 'create' && role === 'student')) && (
            <label>
              Наставник
              <select key={cafeId} name="mentorId" defaultValue={target?.mentor_id ?? ''}>
                <option value="">{target?.mentor_id ? 'Открепить от наставника' : 'Не назначен'}</option>
                {rows
                  .filter((r) => r.role === 'mentor' && (r.cafe_id ?? '') === cafeId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {fullName(m)} · {m.login}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {action === 'own' && <Secret name="current" text="Текущий пароль" />}
          {resetting && (
            <>
              <Secret name="password" text="Новый пароль" />
              <Secret name="repeat" text="Повторите новый пароль" />
              <p>После сохранения потребуется войти заново на всех устройствах.</p>
            </>
          )}
          {action === 'role' && (
            <p>
              Новая роль — {label[next].toLowerCase()}.{' '}
              {student
                ? 'Привязка к наставнику будет снята.'
                : 'Все ученики будут откреплены. Стажёр останется без наставника.'}{' '}
              История тренировок сохранится. Потребуется повторный вход.
            </p>
          )}
          {action === 'delete' && (
            <p>
              Аккаунт и личная история тренировок будут удалены безвозвратно.{' '}
              {!student && 'Ученики будут откреплены. Их аккаунты и результаты сохранятся.'}
            </p>
          )}
          <p role="alert">{error}</p>
          <button className="primary" disabled={busy}>
            {action === 'create'
              ? 'Создать аккаунт'
              : action === 'delete'
                ? 'Удалить аккаунт'
                : action === 'role'
                  ? 'Изменить роль'
                  : 'Сохранить'}
          </button>
          <button className="clear-button" type="button" disabled={busy} onClick={close}>
            Отмена
          </button>
        </form>
      )}
    </Sheet>
  )
}

function Dashboard({ user, logout, cafes }: { cafes: () => void; user: User; logout: () => void }) {
  const [modal, open] = useState<'roles' | 'own' | null>(null)
  const [error, setError] = useState('')
  return (
    <section className="profile dashboard">
      <div className="profile-mark">
        <UserRound size={32} strokeWidth={1.4} />
      </div>
      <h2>{fullName(user)}</h2>
      <p>Администратор</p>
      <div className="row">
        <button className="clear-button" onClick={() => open('own')}>
          <KeyRound size={15} /> Сменить пароль
        </button>
        <button
          className="clear-button"
          onClick={async () => {
            try {
              await api('logout', {})
              logout()
            } catch (e) {
              setError((e as Error).message)
            }
          }}
        >
          <LogOut size={15} /> Выйти
        </button>
      </div>
      <p role="alert">{error}</p>
      {modal === 'own' && <Controls rows={[]} initial="own" close={() => open(null)} done={logout} />}
      <Remote<Overview> path="admin/overview">
        {(data) => (
          <>
            <div className="metrics">
              <button className="stats" onClick={() => open('roles')}>
                <span>Пользователи</span>
                <strong>{data.mentors + data.students}</strong>
                <span>
                  По ролям <ChevronRight size={14} />
                </span>
              </button>
              <button className="stats" onClick={cafes}>
                <span>Кофейни</span>
                <strong>{data.cafes}</strong>
                <span>
                  К списку <ChevronRight size={14} />
                </span>
              </button>
              <div className="stats activity">
                <h3>Активные стажёры</h3>
                <strong>
                  {data.active}
                  <small> из {data.students}</small>
                </strong>
                <p>За последние 7 дней</p>
              </div>
            </div>
            <Statistics data={data} overview />
            {modal === 'roles' && (
              <Sheet title="Пользователи" close={() => open(null)}>
                <div className="breakdown">
                  <p>
                    Стажёры<b>{data.students}</b>
                  </p>
                  <p>
                    Наставники<b>{data.mentors}</b>
                  </p>
                </div>
              </Sheet>
            )}
          </>
        )}
      </Remote>
    </section>
  )
}

function People({ rows, open }: { rows: Employee[]; open: (id: string) => void }) {
  const { cafes } = useContext(DirectoryContext)
  return (
    <div className="recipe-list">
      {!rows.length && <p className="empty">Сотрудники не найдены</p>}
      {rows.map((u) => (
        <button className="person" key={u.id} onClick={() => open(u.id)}>
          <span>
            {fullName(u)}
            <small>
              {label[u.role]} · {u.login}
            </small>
            <small>{cafeName(cafes, u.cafe_id)}</small>
          </span>
          <b>{percent(u)}</b>
          <ChevronRight size={17} />
        </button>
      ))}
    </div>
  )
}

function Card({
  data,
  rows,
  back,
  open,
  refresh,
}: {
  data: Detail
  rows: Employee[]
  back: () => void
  open: (id: string) => void
  refresh: (deleted?: boolean) => void
}) {
  const [menu, show] = useState(false)
  const { cafes } = useContext(DirectoryContext)
  const group = data.role === 'mentor'
  const mentor = rows.find((m) => m.id === data.mentor_id)
  return (
    <>
      <div className="row">
        <button className="clear-button" onClick={back}>
          <ChevronLeft size={17} />
          Назад
        </button>
        <button className="square" aria-label="Управление сотрудником" onClick={() => show(true)}>
          <Ellipsis size={22} />
        </button>
      </div>
      <div className="profile">
        <h2>{fullName(data)}</h2>
        <p>
          {label[data.role]} · {data.login}
        </p>
        <p>{cafeName(cafes, data.cafe_id)}</p>
        <p>
          {group
            ? 'Закреплено учеников — ' + data.members
            : 'Наставник — ' + (mentor ? fullName(mentor) + ' · ' + mentor.login : 'Не назначен')}
        </p>
        <Statistics data={data} group={group} detail={!group} />
      </div>
      {group && (
        <>
          <h3 className="subheading">Ученики</h3>
          {data.students.length ? (
            <People rows={data.students} open={open} />
          ) : (
            <p className="empty">Нет закреплённых учеников</p>
          )}
        </>
      )}
      {menu && <Controls initial="menu" target={data} rows={rows} close={() => show(false)} done={refresh} />}
    </>
  )
}

function Restore({ y, children }: { y: number; children: ReactNode }) {
  useLayoutEffect(() => {
    window.scrollTo(0, y)
  }, [y])
  return children
}
function Directory({ points }: { points: boolean }) {
  const [query, search] = useState('')
  const [filter, choose] = useState('Все')
  const [branch, selectBranch] = useState('all')
  const [point, setPoint] = useState('')
  const [section, setSection] = useState('Наставники')
  const [position, setPosition] = useState(0)
  const [notice, setNotice] = useState('')
  const [creating, create] = useState(false)
  const [version, reload] = useState(0)
  const [stack, setStack] = useState<{ id: string; y: number }[]>([])
  const [scroll, restore] = useState(0)
  function open(id: string) {
    setNotice('')
    setStack([...stack, { id, y: window.scrollY }])
    restore(0)
    window.scrollTo(0, 0)
  }
  function back() {
    setNotice('')
    restore(stack.at(-1)?.y ?? 0)
    setStack(stack.slice(0, -1))
  }
  function refresh(deleted = false) {
    create(false)
    setNotice('')
    reload((v) => v + 1)
    if (deleted) back()
    else restore(window.scrollY)
  }
  function conflict(message: string) {
    refresh()
    setNotice(message + ' Список обновлён.')
    restore(0)
  }
  function visit(next: string) {
    setNotice('')
    if (next) {
      setPosition(window.scrollY)
      setSection('Наставники')
    }
    setPoint(next)
    restore(next ? 0 : position)
  }
  const id = stack.at(-1)?.id
  return (
    <section className="students directory">
      {notice && <p role="alert">{notice}</p>}
      <Remote<Cafe[]> key={version} path="admin/cafes">
        {(cafes) => (
          <DirectoryContext.Provider value={{ cafes, conflict }}>
            {points && !point ? (
              <Restore y={scroll}>
                <CafeList
                  query={query}
                  search={search}
                  open={visit}
                  created={(newId) => {
                    refresh()
                    visit(newId)
                  }}
                />
              </Restore>
            ) : (
              <Remote<Employee[]> path={base}>
                {(rows) => {
                  if (id)
                    return (
                      <Remote<Detail> back={back} key={id} path={base + '/' + id}>
                        {(data) => (
                          <Restore y={scroll}>
                            <Card data={data} rows={rows} back={back} open={open} refresh={refresh} />
                          </Restore>
                        )}
                      </Remote>
                    )
                  const cafe = cafes.find((c) => c.id === point)
                  if (cafe)
                    return (
                      <Remote<Stats> key={point} path={'admin/cafes/' + point} back={() => visit('')}>
                        {(stats) => (
                          <Restore y={scroll}>
                            <CafeCard
                              cafe={cafe}
                              rows={rows}
                              stats={stats}
                              filter={section}
                              choose={setSection}
                              open={open}
                              back={() => visit('')}
                              refresh={refresh}
                            />
                          </Restore>
                        )}
                      </Remote>
                    )
                  const result = rows.filter(
                    (u) =>
                      byRole(u, filter) &&
                      (branch === 'all' || (u.cafe_id ?? '') === branch) &&
                      matches(query, u.name, u.surname, u.login),
                  )
                  return (
                    <Restore y={scroll}>
                      <div className="row">
                        <h1>Пользователи</h1>
                        <button className="square" aria-label="Создать аккаунт" onClick={() => create(true)}>
                          <Plus size={22} />
                        </button>
                      </div>
                      <SearchBox query={query} set={search} placeholder="Имя, фамилия или логин" />
                      <Filters filter={filter} choose={choose} />
                      <CafeSelect filter value={branch} set={selectBranch} />
                      <People rows={result} open={open} />
                      {creating && <Controls rows={rows} initial="create" close={() => create(false)} done={refresh} />}
                    </Restore>
                  )
                }}
              </Remote>
            )}
          </DirectoryContext.Provider>
        )}
      </Remote>
    </section>
  )
}
export function Admin({
  user,
  logout,
  tab,
  cafes,
}: {
  user: User
  logout: () => void
  tab: string
  cafes: () => void
}) {
  return (
    <div className="admin">
      {tab === 'overview' ? (
        <Dashboard user={user} logout={logout} cafes={cafes} />
      ) : (
        <Directory key={tab} points={tab === 'cafes'} />
      )}
    </div>
  )
}
