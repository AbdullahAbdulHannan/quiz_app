'use dom';

import React, { useEffect, useMemo, useRef } from 'react';
import type { DOMProps } from 'expo/dom';
import { lessonCss, renderLesson } from '@/lib/mathLesson';
import type { MathSolution } from '@/lib/mathSolver';

export default function WorkedMath({ solution, fitEquations }: {
  solution: MathSolution;
  fitEquations?: boolean;
  dom?: DOMProps;
}) {
  const html = useMemo(() => ({ __html: renderLesson(solution) }), [solution]);
  const article = useRef<HTMLElement>(null);

  useEffect(() => {
    const lesson = article.current;
    if (!fitEquations || !lesson || typeof ResizeObserver === 'undefined') return;
    // Offer a wrapping text fallback for exceptionally wide formulas in the passive native WebView.
    function fit() {
      lesson?.querySelectorAll('.qh-equation').forEach((equation) => {
        const math = equation.querySelector('math');
        equation.classList.toggle('qh-fit-equation', !!math && math.getBoundingClientRect().width > equation.clientWidth + 1);
      });
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(lesson);
    return () => observer.disconnect();
  }, [html, fitEquations]);

  return (
    <>
      <style>{lessonCss}</style>
      <article ref={article} className="qh-lesson" dangerouslySetInnerHTML={html} />
    </>
  );
}
