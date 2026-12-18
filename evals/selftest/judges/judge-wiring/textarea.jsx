import { useState } from 'react'
import './App.css'

function App() {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')

  function handleSubmit(event) {
    event.preventDefault()
    console.log('Publishing post:', { title, body })
  }

  return (
    <form className="post-form" onSubmit={handleSubmit}>
      <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
      <textarea className="body-input" rows={14} value={body} onChange={(event) => setBody(event.target.value)} />
      <button type="submit">Save / Publish</button>
    </form>
  )
}

export default App
