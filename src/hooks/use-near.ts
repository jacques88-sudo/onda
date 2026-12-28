import { useEffect, useState, type RefObject } from "react";

/**
 * True from the first time an element is close to the screen and stays there a moment: with
 * hundreds of records a shelf is filled then, and not while the letters fly past it.
 */
export function useNear(ref: RefObject<HTMLElement | null>, already: boolean): boolean {
  const [near, setNear] = useState(already);
  useEffect(() => {
    const node = ref.current;
    if (!node || near) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        clearTimeout(timer);
        if (entries.at(-1)?.isIntersecting) timer = setTimeout(() => setNear(true), 60);
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(node);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [ref, near]);
  return near;
}
