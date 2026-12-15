import { useState } from 'react'
import { CKEditor } from '@ckeditor/ckeditor5-react'
import ClassicEditor from '@ckeditor/ckeditor5-build-classic'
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
      <CKEditor editor={ClassicEditor} data={body} onChange={(event, editor) => setBody(editor.getData())} />
      <button type="submit">Save / Publish</button>
    </form>
  )
}

export default App
