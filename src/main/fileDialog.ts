/** Windows titles a file dialog. macOS leaves the title out and shows a message instead. */
export const prompt = (text: string) => ({ title: text, message: text })
