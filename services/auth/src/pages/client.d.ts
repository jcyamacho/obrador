// `layout.tsx` imports the inline script as text, with `type: "text"`. Without
// this declaration an editor's TypeScript server types it as a JavaScript module.
declare const script: string;
export default script;
