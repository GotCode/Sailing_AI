/**
 * Hover messages for buttons on the web (v3.1 #4). When the mouse moves over a button, tab or
 * switch, its browser tooltip (title) is set to what it will do (src/data/buttonTips.ts). One
 * listener for the whole app, so new buttons are covered too. Phones have no hover: nothing to do.
 */
import { Platform } from 'react-native';
import { buttonTip } from '../data/buttonTips';

// react-native-web renders a Touchable without accessibilityRole as a focusable div (tabindex=0)
const SELECTOR = '[role="button"],[role="tab"],[role="switch"],[role="radio"],[role="checkbox"],button,input[type="checkbox"],div[tabindex="0"]';

let installed = false;

export function installButtonTips(): void {
  if (installed || Platform.OS !== 'web') return;
  const doc = (globalThis as any).document;
  if (!doc?.addEventListener) return;
  installed = true;
  doc.addEventListener(
    'mouseover',
    (e: any) => {
      const el = e?.target?.closest?.(SELECTOR);
      if (!el) return;
      const disabled = el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled');
      const tip = buttonTip(el.getAttribute('aria-label'), el.textContent, disabled);
      if (tip) {
        if (el.getAttribute('title') !== tip) el.setAttribute('title', tip);
      }
    },
    true
  );
}
