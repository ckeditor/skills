import { useState } from 'react'
import type { ClassicEditor } from 'ckeditor5'
import { saveDraft } from './api/drafts.ts'
import ArticleEditor from './components/ArticleEditor.tsx'
import './App.css'

function App() {
  const [title, setTitle] = useState('Welcome to the Articles workspace')
  const [readingTimeElement, setReadingTimeElement] = useState<HTMLSpanElement | null>(null)
  const [editor, setEditor] = useState<ClassicEditor | null>(null)
  const [saveStatus, setSaveStatus] = useState('')

  async function handleSaveDraft() {
    if (!editor) {
      return
    }

    try {
      await saveDraft(editor.getData())
      setSaveStatus(`Draft saved at ${new Date().toLocaleTimeString()}`)
    } catch {
      setSaveStatus('Could not save the draft')
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Articles</h1>
      </header>

      <main className="article">
        <label className="article__title-label" htmlFor="article-title">
          Title
        </label>
        <input
          id="article-title"
          className="article__title"
          type="text"
          placeholder="Article title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />

        {readingTimeElement && (
          <ArticleEditor readingTimeTarget={readingTimeElement} onReady={setEditor} />
        )}

        <footer className="status-bar">
          <span ref={setReadingTimeElement} className="status-bar__reading-time" />
          <span className="status-bar__save-status" role="status">
            {saveStatus}
          </span>
          <button
            type="button"
            className="status-bar__save"
            disabled={!editor}
            onClick={handleSaveDraft}
          >
            Save draft
          </button>
        </footer>
      </main>
    </div>
  )
}

export default App
