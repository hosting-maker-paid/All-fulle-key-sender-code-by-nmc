/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from "react";

declare global {
  interface Window {
    lucide?: { createIcons?: () => void };
  }
}

export default function App() {
  useEffect(() => {
    window.lucide?.createIcons?.();
  }, []);

  return null;
}
