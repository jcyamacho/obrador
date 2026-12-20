/** Where the inline script shows the outcome of a form. It stays hidden until there is one. */
export function StatusBox() {
  return (
    <div id="status" class="status" hidden>
      <span class="status-icon" aria-hidden="true"></span>
      <span class="status-text"></span>
    </div>
  );
}
