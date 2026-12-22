import { useEffect, useRef } from 'react';

import { datePlaceholder, formatIsoDate } from '../lib/dateFormat';
import { useSiteLocale } from '../providers/useSiteLocale';

type PickerInput = HTMLInputElement & { showPicker?: () => void };

/**
 * A date field that shows its value the portal's way for the site language
 * (17/set/2026, Sep/17/2026). A native <input type="date"> draws the date in the
 * browser's language, not the site's, so it stays invisible and only supplies
 * the platform date picker. The value is still YYYY-MM-DD.
 *
 * The invisible native input lies over the visible field. On a device with a touch
 * screen it takes the touch itself: iOS Safari opens its picker only for the date
 * input the finger landed on and ignores showPicker() called from a tap on another
 * field, so phones could not enter a date at all. Where there is no touch screen,
 * clicks pass through it to the visible field, which opens the picker by script.
 */
export function DateInput({
  id,
  value,
  onChange,
  className = '',
  disabled = false,
  min,
  max,
  pickerStart
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
  /** Where an empty field's picker opens, e.g. a plausible birth year instead of today. */
  pickerStart?: string;
}) {
  const { locale } = useSiteLocale();
  const pickerRef = useRef<HTMLInputElement>(null);
  const lastPointerType = useRef('');
  const labelClicked = useRef(false);
  // An empty field's picker opens on pickerStart because the hidden input holds it
  // first. It holds it with a five-digit year (02000-01-01 names the same day): the
  // picker hands back 2000-01-01, so choosing exactly that day still changes the
  // value. Holding 2000-01-01 itself, that choice fired no event and the field stayed empty.
  const pickerOpeningValue = pickerStart ? `0${pickerStart}` : '';

  // The native input is left uncontrolled and kept in step here. React copies a
  // controlled input's value into its value attribute, the default a form reset goes
  // back to, and the Reset button of iOS's date picker goes back to it as well: with
  // the attribute set, Reset kept the date and an optional date could not be emptied.
  useEffect(() => {
    const input = pickerRef.current;
    if (input && input.value !== value) input.value = value;
  }, [value]);

  const primePicker = (input: HTMLInputElement) => {
    if (!value && pickerOpeningValue) input.value = pickerOpeningValue;
  };

  const showPicker = (input: PickerInput) => {
    try {
      input.showPicker?.();
    } catch {
      // Refused (no user gesture, or a browser without pickers for date inputs): nothing to open.
    }
  };

  const openPicker = () => {
    const input = pickerRef.current;
    if (!input || disabled) return;
    primePicker(input);
    if (typeof (input as PickerInput).showPicker === 'function') {
      showPicker(input);
      return;
    }
    input.click();
  };

  return (
    <span className="relative block">
      <input
        id={id}
        type="text"
        readOnly
        disabled={disabled}
        className={`${className} ${disabled ? '' : 'cursor-pointer'}`}
        value={formatIsoDate(value, locale)}
        onClick={() => {
          openPicker();
          // On a touch screen a tap on the field lands on the native input above it, so a
          // click here came through the field's label. Android opens the picker for it, iOS
          // does not, and the label then focuses this field, which looked ready to type in
          // but took nothing: let that focus go (onFocus below).
          if (!window.matchMedia?.('(any-pointer: coarse)').matches) return;
          labelClicked.current = true;
          window.setTimeout(() => {
            labelClicked.current = false;
          });
        }}
        onFocus={event => {
          if (!labelClicked.current) return;
          labelClicked.current = false;
          event.currentTarget.blur();
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openPicker();
          } else if ((event.key === 'Backspace' || event.key === 'Delete') && value && !disabled) {
            // The field is read-only, so this is the keyboard's way to empty an optional date.
            event.preventDefault();
            onChange('');
          }
        }}
        placeholder={datePlaceholder(locale)}
      />
      <input
        ref={pickerRef}
        type="date"
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full cursor-pointer opacity-0 [@media(any-pointer:coarse)]:pointer-events-auto"
        min={min}
        max={max}
        onPointerDown={event => {
          lastPointerType.current = event.pointerType;
          primePicker(event.currentTarget);
        }}
        onClick={event => {
          // A touch opens the platform picker by itself. A mouse on a touch-screen
          // computer lands in the date input's invisible day/month/year boxes instead,
          // where desktop Chrome opens nothing, so ask for the picker.
          if (lastPointerType.current === 'mouse') showPicker(event.currentTarget);
        }}
        onChange={event => onChange(event.target.value)}
        onBlur={event => {
          if (!value && pickerOpeningValue && event.currentTarget.value === pickerOpeningValue) {
            event.currentTarget.value = '';
          }
        }}
      />
    </span>
  );
}
