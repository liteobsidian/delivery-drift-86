import { Routes, Route } from 'react-router'
import Home from './pages/Home'
import { stagingBase } from './staging'

export default function App() {
  return (
    <Routes>
      <Route path={stagingBase ? "*" : "/"} element={<Home />} />
    </Routes>
  )
}
