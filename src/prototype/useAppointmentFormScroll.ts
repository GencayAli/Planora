import { useCallback, useEffect, useRef } from 'react';
import type { ScrollViewInstance } from 'react-native';

import type { ScreenId } from './types';

/** Keep the contextual editor in the existing calendar scroll area. */
export function useAppointmentFormScroll(screen: ScreenId, formOpen: boolean) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const previous = useRef({ screen, formOpen });
  const scrollToForm = useCallback(() => {
    if (screen === 'calendar' && formOpen) scrollRef.current?.scrollToEnd({ animated: false });
  }, [screen, formOpen]);

  useEffect(() => {
    if (screen !== 'calendar' || !formOpen) return;
    const frame = requestAnimationFrame(scrollToForm);
    return () => cancelAnimationFrame(frame);
  }, [screen, formOpen, scrollToForm]);

  useEffect(() => {
    const leftForm = previous.current.formOpen && !formOpen;
    const changedScreen = previous.current.screen !== screen;
    previous.current = { screen, formOpen };
    if (leftForm || changedScreen) scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [screen, formOpen]);

  return { scrollRef, scrollToForm };
}
