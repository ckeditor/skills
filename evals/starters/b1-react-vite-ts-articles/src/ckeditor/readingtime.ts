import { Plugin, type Model, type ModelDocumentChangeEvent } from 'ckeditor5'

export interface ReadingTimeConfig {
  /**
   * The element that shows the reading time, for example "3 min read".
   */
  target?: HTMLElement

  /**
   * The reading speed. The default value is 200 words per minute.
   */
  wordsPerMinute?: number
}

declare module '@ckeditor/ckeditor5-core' {
  interface EditorConfig {
    /**
     * The configuration of the reading time feature.
     */
    readingTime?: ReadingTimeConfig
  }
}

const DEFAULT_WORDS_PER_MINUTE = 200

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu

/**
 * Shows the reading time of the content in an element outside the editor.
 */
export class ReadingTime extends Plugin {
  static get pluginName() {
    return 'ReadingTime' as const
  }

  init(): void {
    const { model } = this.editor
    const { target, wordsPerMinute = DEFAULT_WORDS_PER_MINUTE } =
      this.editor.config.get('readingTime') ?? {}

    if (!target) {
      return
    }

    // The editor also fires this event when it loads the initial data.
    this.listenTo<ModelDocumentChangeEvent>(model.document, 'change:data', () => {
      const minutes = Math.ceil(countWords(model) / wordsPerMinute)

      target.textContent = `${minutes} min read`
    })
  }
}

function countWords(model: Model): number {
  let text = ''

  for (const root of model.document.getRoots()) {
    for (const item of model.createRangeIn(root).getItems()) {
      // A space at each element keeps the words of two blocks apart.
      text += item.is('$textProxy') ? item.data : ' '
    }
  }

  return text.match(WORD)?.length ?? 0
}
