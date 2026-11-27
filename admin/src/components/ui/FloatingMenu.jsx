import Dropdown from 'react-bootstrap/Dropdown';

/**
 * A dropdown menu that floats above scrolling cards and tables instead of being cut off by them. Use this wherever a menu
 * needs the "fixed" position strategy.
 *
 * The menu must already be `position: fixed` when its place is first measured. Setting only the strategy measures it as
 * an absolute box and then applies those numbers to the screen, which threw menus into the top right corner.
 */
export function FloatingMenu({ style, ...props }) {
  return <Dropdown.Menu {...props} popperConfig={{ strategy: 'fixed' }} style={{ position: 'fixed', ...style }} />;
}
