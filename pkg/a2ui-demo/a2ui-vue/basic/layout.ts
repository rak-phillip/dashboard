const FLEX: Record<string, string> = {
  start:        'flex-start',
  center:       'center',
  end:          'flex-end',
  stretch:      'stretch',
  spaceBetween: 'space-between',
  spaceAround:  'space-around',
  spaceEvenly:  'space-evenly',
};

/** Maps Basic Catalog `justify`/`align`/`weight` values to flexbox styles. */
export function flexStyle(justify?: string, align?: string, weight?: number): Record<string, string> {
  const style: Record<string, string> = {};

  if (justify && FLEX[justify]) {
    style.justifyContent = FLEX[justify];
  }
  if (align && FLEX[align]) {
    style.alignItems = FLEX[align];
  }
  if (typeof weight === 'number') {
    style.flex = `${ weight } 1 0`;
  }

  return style;
}
