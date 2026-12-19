import { useState, type FormEvent } from 'react'
import { Coffee, UserRound } from 'lucide-react'
import { api, setSession, type User } from './api'

export function Account({
  user,
  update,
  back,
  notice,
}: {
  user: User | null
  update: (user: User) => void
  back?: () => void
  notice: string
}) {
  const [mode, setMode] = useState<'start' | 'login' | 'register'>('start')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(notice)
  const register = mode === 'register'
  const title = user
    ? user.name
      ? 'Изменить имя'
      : 'Как вас зовут?'
    : register
      ? 'Регистрация'
      : mode === 'login'
        ? 'Вход'
        : 'ТЕМПЕР'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try {
      if (user) update(await api<User>('name', values))
      else {
        const result = await api<{ user: User; csrf: string }>(mode, values)
        setSession(result.csrf)
        update(result.user)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="app account">
      <header className="screen-header">
        <div className="brand">
          <Coffee size={17} />
          ТЕМПЕР
        </div>
      </header>
      <main>
        {!user && mode === 'start' ? (
          <section className="welcome">
            <div className="profile-mark">
              <Coffee size={32} />
            </div>
            <h1>Тренажёр бариста</h1>
            <button
              className="primary"
              onClick={() => {
                setError('')
                setMode('login')
              }}
            >
              Войти в учётную запись
            </button>
            <button
              className="primary secondary"
              onClick={() => {
                setError('')
                setMode('register')
              }}
            >
              Зарегистрироваться
            </button>
            <p role="alert">{error}</p>
          </section>
        ) : (
          <form key={user?.id ?? mode} onSubmit={submit}>
            <div className="profile-mark">
              <UserRound size={32} />
            </div>
            <h1>{title}</h1>
            {user ? (
              <>
                <label>
                  Имя
                  <input name="name" required maxLength={64} defaultValue={user.name ?? ''} />
                </label>
                {user.role !== 'student' && (
                  <label>
                    Фамилия
                    <input name="surname" required maxLength={64} defaultValue={user.surname ?? ''} />
                  </label>
                )}
              </>
            ) : (
              <>
                <label>
                  Логин
                  <input name="login" autoCapitalize="none" autoComplete="username" required maxLength={64} />
                </label>
                <label>
                  Пароль
                  <input
                    name="password"
                    type="password"
                    required
                    maxLength={256}
                    autoComplete={register ? 'new-password' : 'current-password'}
                  />
                </label>
                {register && (
                  <label>
                    Код
                    <input name="code" autoCapitalize="none" autoComplete="off" maxLength={128} required />
                  </label>
                )}
              </>
            )}
            <p role="alert">{error}</p>
            <button className="primary" disabled={busy}>
              {user ? 'Сохранить' : register ? 'Создать учётную запись' : 'Войти'}
            </button>
            {(!user || back) && (
              <button
                className="clear-button"
                disabled={busy}
                type="button"
                onClick={
                  back ??
                  (() => {
                    setError('')
                    setMode('start')
                  })
                }
              >
                Назад
              </button>
            )}
          </form>
        )}
      </main>
    </div>
  )
}
