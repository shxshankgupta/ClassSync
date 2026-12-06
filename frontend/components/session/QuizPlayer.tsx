'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { QuizQuestion } from '@/app/api/ai/quiz/route';

interface QuizPlayerProps {
  quiz: QuizQuestion[] | null;
  onGenerate: () => Promise<void>;
  isGenerating: boolean;
}

export function QuizPlayer({ quiz, onGenerate, isGenerating }: QuizPlayerProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [isCompleted, setIsCompleted] = useState(false);

  if (!quiz || quiz.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center space-y-4">
        <div className="h-14 w-14 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-2xl flex items-center justify-center">
          <HelpCircle className="h-7 w-7" />
        </div>
        <div>
          <h4 className="font-bold text-white text-base">Generate Knowledge Quiz</h4>
          <p className="text-xs text-slate-400 max-w-sm mt-1">
            Let Gemini AI formulate multiple-choice questions to test your comprehension of today&apos;s session.
          </p>
        </div>
        <button
          onClick={onGenerate}
          disabled={isGenerating}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white text-xs font-bold transition shadow-lg disabled:opacity-50"
        >
          {isGenerating ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Generating Quiz…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Generate Interactive Quiz</span>
            </>
          )}
        </button>
      </div>
    );
  }

  const currentQ = quiz[currentIndex];
  const selected = selectedAnswers[currentIndex];
  const hasAnswered = selected !== undefined;

  const handleSelect = (idx: number) => {
    if (hasAnswered) return;
    setSelectedAnswers((prev) => ({ ...prev, [currentIndex]: idx }));
  };

  const handleNext = () => {
    if (currentIndex < quiz.length - 1) {
      setCurrentIndex((idx) => idx + 1);
    } else {
      setIsCompleted(true);
    }
  };

  const handleRestart = () => {
    setSelectedAnswers({});
    setCurrentIndex(0);
    setIsCompleted(false);
  };

  // ── Results Summary Screen ─────────────────────────────────────────────────
  if (isCompleted) {
    let score = 0;
    quiz.forEach((q, idx) => {
      if (selectedAnswers[idx] === q.correctIndex) score += 1;
    });
    const percentage = Math.round((score / quiz.length) * 100);

    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center space-y-5 animate-in fade-in select-none">
        <div className="h-16 w-16 bg-amber-500/20 text-amber-400 rounded-3xl flex items-center justify-center border border-amber-500/30">
          <Trophy className="h-8 w-8 animate-bounce" />
        </div>
        <div>
          <h3 className="text-xl font-bold text-white">Quiz Completed!</h3>
          <p className="text-sm text-slate-400 mt-1">
            You scored <span className="font-extrabold text-amber-400">{score}</span> out of{' '}
            <span className="font-extrabold text-white">{quiz.length}</span> ({percentage}%)
          </p>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            onClick={handleRestart}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retake Quiz</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden select-none">
      {/* ── Top Progress Header ──────────────────────────────────────────── */}
      <div className="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-white">
            Question {currentIndex + 1} of {quiz.length}
          </span>
          {currentQ.concept && (
            <span className="text-[10px] bg-blue-500/20 text-blue-300 font-bold px-2 py-0.5 rounded-full">
              {currentQ.concept}
            </span>
          )}
        </div>

        {/* Progress Dots */}
        <div className="flex items-center gap-1">
          {quiz.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 w-4 rounded-full transition-all ${
                i === currentIndex
                  ? 'bg-blue-500 w-6'
                  : selectedAnswers[i] !== undefined
                  ? selectedAnswers[i] === quiz[i].correctIndex
                    ? 'bg-emerald-500'
                    : 'bg-red-500'
                  : 'bg-slate-800'
              }`}
            />
          ))}
        </div>
      </div>

      {/* ── Question & Options ───────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <h4 className="text-sm font-bold text-white leading-relaxed">{currentQ.question}</h4>

        <div className="space-y-2 pt-1">
          {currentQ.options.map((option, optIdx) => {
            const isSelected = selected === optIdx;
            const isCorrect = optIdx === currentQ.correctIndex;

            let btnCls = 'bg-slate-950/60 border-slate-800 text-slate-200 hover:bg-slate-800/80';
            if (hasAnswered) {
              if (isCorrect) {
                btnCls = 'bg-emerald-950/80 border-emerald-500/80 text-emerald-100 shadow-sm';
              } else if (isSelected) {
                btnCls = 'bg-red-950/80 border-red-500/80 text-red-100';
              } else {
                btnCls = 'bg-slate-950/30 border-slate-900 text-slate-500';
              }
            }

            return (
              <button
                key={optIdx}
                onClick={() => handleSelect(optIdx)}
                disabled={hasAnswered}
                className={`w-full p-3 rounded-2xl border text-left text-xs transition flex items-center justify-between gap-3 ${btnCls}`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-6 w-6 rounded-lg bg-slate-800 text-slate-300 font-bold flex items-center justify-center text-[11px] shrink-0">
                    {String.fromCharCode(65 + optIdx)}
                  </span>
                  <span>{option}</span>
                </div>
                {hasAnswered && isCorrect && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                )}
                {hasAnswered && isSelected && !isCorrect && (
                  <XCircle className="h-4 w-4 text-red-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Explanation Card */}
        {hasAnswered && (
          <div className="p-3.5 bg-slate-950 border border-slate-800 rounded-2xl text-xs space-y-1 animate-in slide-in-from-bottom-2">
            <p className="font-bold text-slate-300 flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" /> Explanation
            </p>
            <p className="text-slate-400 leading-relaxed">{currentQ.explanation}</p>
          </div>
        )}
      </div>

      {/* ── Footer Navigation ────────────────────────────────────────────── */}
      {hasAnswered && (
        <div className="p-4 border-t border-slate-800 bg-slate-950 flex items-center justify-end shrink-0">
          <button
            onClick={handleNext}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-md"
          >
            <span>{currentIndex < quiz.length - 1 ? 'Next Question' : 'View Results'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
