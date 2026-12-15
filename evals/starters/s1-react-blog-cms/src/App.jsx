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
    <div className="app">
      <header className="app-header">
        <h1>My Blog — Admin</h1>
      </header>

      <main className="content">
        <form className="post-form" onSubmit={handleSubmit}>
          <h2>Write a new post</h2>

          <label className="field">
            <span className="field-label">Title</span>
            <input
              type="text"
              className="title-input"
              placeholder="Post title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <label className="field">
            <span className="field-label">Post body</span>
            <textarea
              className="body-input"
              placeholder="Write your post content here…"
              rows={14}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>

          <div className="actions">
            <button type="submit" className="publish-button">
              Save / Publish
            </button>
          </div>
        </form>
      </main>
    </div>
  )
}

export default App
