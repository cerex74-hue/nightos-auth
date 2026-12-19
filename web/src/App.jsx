import React, { useEffect, useState } from 'react'
import { RibbonBackdrop } from './components/Shared.jsx'
import LoginPage from './pages/LoginPage.jsx'
import ResetPage from './pages/ResetPage.jsx'
import AdminPage from './pages/AdminPage.jsx'

export default function App() {
  const [route, setRoute] = useState(() => window.location.pathname || '/')

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || '/')
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = (path) => {
    window.history.pushState({}, '', path)
    setRoute(path)
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-black">
      <RibbonBackdrop />
      {route.startsWith('/reset') ? (
        <ResetPage navigate={navigate} />
      ) : route.startsWith('/admin') ? (
        <AdminPage navigate={navigate} />
      ) : (
        <LoginPage navigate={navigate} />
      )}
    </div>
  )
}
