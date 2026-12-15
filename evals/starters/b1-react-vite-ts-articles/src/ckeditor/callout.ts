import {
  ButtonView,
  Command,
  IconInfo,
  Plugin,
  findOptimalInsertionRange,
  type ViewElement,
} from 'ckeditor5'

const CALLOUT_TYPES = ['info', 'warning', 'tip'] as const

export type CalloutType = (typeof CALLOUT_TYPES)[number]

const CALLOUT_TYPE_CLASS = new RegExp(`^callout--(${CALLOUT_TYPES.join('|')})$`)

/**
 * Inserts an empty callout at the selection and puts the caret in it.
 */
class InsertCalloutCommand extends Command {
  override refresh(): void {
    const { model } = this.editor
    const position = model.document.selection.getFirstPosition()

    this.isEnabled =
      position !== null &&
      position.findAncestor('callout') === null &&
      model.schema.findAllowedParent(position, 'callout') !== null
  }

  override execute({ type = 'info' }: { type?: CalloutType } = {}): void {
    const { model } = this.editor

    model.change((writer) => {
      const paragraph = writer.createElement('paragraph')
      const callout = writer.createElement('callout', { calloutType: type })

      writer.append(paragraph, callout)
      model.insertContent(callout, findOptimalInsertionRange(model.document.selection, model))
      writer.setSelection(paragraph, 0)
    })
  }
}

/**
 * Callout boxes for information, warnings, and tips in an article:
 * `<aside class="callout callout--info">`.
 */
export class Callout extends Plugin {
  static get pluginName() {
    return 'Callout' as const
  }

  init(): void {
    const editor = this.editor
    const { conversion, model } = editor

    model.schema.register('callout', {
      allowWhere: '$block',
      allowContentOf: '$root',
      allowAttributes: ['calloutType'],
    })

    conversion.for('upcast').elementToElement({
      view: { name: 'aside', classes: ['callout', CALLOUT_TYPE_CLASS] },
      model: (viewElement, { writer }) =>
        writer.createElement('callout', { calloutType: getCalloutType(viewElement) }),
    })

    // Articles from the old CMS use <div class="note"> for notes. The editor loads them as info callouts.
    conversion.for('upcast').elementToElement({
      view: { name: 'div', classes: 'note' },
      model: (_viewElement, { writer }) => writer.createElement('callout', { calloutType: 'info' }),
    })

    conversion.for('downcast').elementToElement({
      model: { name: 'callout', attributes: ['calloutType'] },
      view: (modelElement, { writer }) =>
        writer.createContainerElement('aside', {
          class: `callout callout--${modelElement.getAttribute('calloutType')}`,
        }),
    })

    const command = new InsertCalloutCommand(editor)

    editor.commands.add('insertCallout', command)

    editor.ui.componentFactory.add('callout', (locale) => {
      const button = new ButtonView(locale)

      button.set({
        label: locale.t('Callout'),
        icon: IconInfo,
        tooltip: true,
      })

      button.bind('isEnabled').to(command, 'isEnabled')

      this.listenTo(button, 'execute', () => {
        editor.execute('insertCallout')
        editor.editing.view.focus()
      })

      return button
    })
  }
}

function getCalloutType(viewElement: ViewElement): CalloutType {
  return CALLOUT_TYPES.find((type) => viewElement.hasClass(`callout--${type}`)) ?? 'info'
}
