'use client';

import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from './ThemeProvider';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();

  return (
    <button
      onClick={toggleTheme}
      type="button"
      title={`Switch to ${theme === 'dark' ? 'Light (Notebook Grid)' : 'Dark (Chalkboard)'} mode`}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/10 bg-[#2A4A3B] text-xs font-mono font-bold text-[#F7F3E8] hover:bg-[#345c4a] transition shadow-sm select-none"
    >
      {theme === 'dark' ? (
        <>
          <Sun className="h-3.5 w-3.5 text-[#E8B84B]" />
          <span>Light</span>
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5 text-[#2B3A67]" />
          <span>Dark</span>
        </>
      )}
    </button>
  );
}
