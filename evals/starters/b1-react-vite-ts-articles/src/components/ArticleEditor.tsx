import { CKEditor } from '@ckeditor/ckeditor5-react'
import {
  Autosave,
  BlockQuote,
  Bold,
  ClassicEditor,
  Essentials,
  GeneralHtmlSupport,
  Heading,
  Image,
  ImageCaption,
  ImageInsertViaUrl,
  ImageToolbar,
  Italic,
  Link,
  List,
  Paragraph,
  Table,
  TableToolbar,
} from 'ckeditor5'
import 'ckeditor5/ckeditor5.css'

import { saveDraft } from '../api/drafts.ts'
import { Callout } from '../ckeditor/callout.ts'
import { ReadingTime } from '../ckeditor/readingtime.ts'
import welcomeArticle from '../fixtures/welcome-article.html?raw'

interface ArticleEditorProps {
  /**
   * The element in the status bar that shows the reading time.
   */
  readingTimeTarget: HTMLElement
  onReady?: (editor: ClassicEditor) => void
}

function ArticleEditor({ readingTimeTarget, onReady }: ArticleEditorProps) {
  return (
    <div className="article-editor">
      <CKEditor
        editor={ClassicEditor}
        config={{
          licenseKey: 'GPL',
          plugins: [
            Essentials,
            Paragraph,
            Heading,
            Bold,
            Italic,
            Link,
            List,
            Image,
            ImageCaption,
            ImageToolbar,
            ImageInsertViaUrl,
            Table,
            TableToolbar,
            BlockQuote,
            Autosave,
            GeneralHtmlSupport,
            Callout,
            ReadingTime,
          ],
          toolbar: [
            'undo',
            'redo',
            '|',
            'heading',
            '|',
            'bold',
            'italic',
            'link',
            '|',
            'bulletedList',
            'numberedList',
            'blockQuote',
            'callout',
            '|',
            'insertImage',
            'insertTable',
          ],
          heading: {
            options: [
              { model: 'paragraph', title: 'Paragraph', class: 'ck-heading_paragraph' },
              { model: 'heading2', view: 'h2', title: 'Heading 2', class: 'ck-heading_heading2' },
              { model: 'heading3', view: 'h3', title: 'Heading 3', class: 'ck-heading_heading3' },
            ],
          },
          htmlSupport: {
            allow: [{ name: /^(div|section)$/, classes: /^embed-/ }],
          },
          image: {
            toolbar: ['toggleImageCaption', 'imageTextAlternative'],
          },
          table: {
            contentToolbar: ['tableColumn', 'tableRow', 'mergeTableCells'],
          },
          autosave: {
            save: (editor) => saveDraft(editor.getData()),
          },
          readingTime: {
            target: readingTimeTarget,
            wordsPerMinute: 220,
          },
          root: {
            initialData: welcomeArticle,
          },
        }}
        onReady={onReady}
      />
    </div>
  )
}

export default ArticleEditor
