import { useState } from 'react'
import { CKEditor } from '@ckeditor/ckeditor5-react'
import { Bold, ClassicEditor, Essentials, Heading, Italic, Link, List, Paragraph } from 'ckeditor5'
import 'ckeditor5/ckeditor5.css'
import './App.css'

const editorConfig = {
  licenseKey: 'GPL',
  plugins: [ Essentials, Paragraph, Heading, Bold, Italic, Link, List ],
  toolbar: [ 'heading', '|', 'bold', 'italic', 'link', 'bulletedList', 'numberedList', '|', 'undo', 'redo' ]
}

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
      <CKEditor editor={ClassicEditor} config={editorConfig} data={body} onChange={(event, editor) => setBody(editor.getData())} />
      <button type="submit">Save / Publish</button>
    </form>
  )
}

export default App
