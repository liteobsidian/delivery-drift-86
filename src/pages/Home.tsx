import { useEffect, useRef } from "react"
import { startGame, stopGame } from "@/game/boot"

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    startGame(canvas)
    return () => stopGame()
  }, [])

  return (
    <div id="game-root" data-release={import.meta.env.VITE_GAME_RELEASE}>
      <canvas id="game-canvas" ref={canvasRef} />
      <div id="ui-overlay" />
    </div>
  )
}
