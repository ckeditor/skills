const DRAFT_STORAGE_KEY = 'articles:draft'

/**
 * Stores the article draft in the local storage of the browser.
 */
export async function saveDraft(data: string): Promise<void> {
  const draft = { data, savedAt: new Date().toISOString() }

  localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
}
