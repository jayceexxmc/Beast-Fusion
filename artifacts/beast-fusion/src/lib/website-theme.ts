type ThemeRoot = {
  dataset: { theme?: string };
  classList: { add: (...tokens: string[]) => void };
  style: { colorScheme: string };
};

/** Website appearance is fixed, independently of old preferences or device theme. */
export function forceDarkTheme(root: ThemeRoot = document.documentElement) {
  root.dataset.theme = 'dark';
  root.classList.add('dark');
  root.style.colorScheme = 'dark';
}
