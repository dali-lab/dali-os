/** Built once per color scheme by src/theme.ts, which holds the colors. */
module.exports = ({ palette, brand }) => ({
  theme: {
    extend: {
      colors: {
        ...palette,
        'brand-navy': brand.navy,
        'brand-dark-navy': brand.darkNavy,
        'brand-pale-teal': brand.paleTeal,
        'brand-pale-coral': brand.paleCoral,
      },
      fontSize: {
        title: ['24px', { lineHeight: '30px' }],
        heading: ['18px', { lineHeight: '24px' }],
        body: ['15px', { lineHeight: '21px' }],
        detail: ['13px', { lineHeight: '18px' }],
        tag: ['12px', { lineHeight: '16px' }],
      },
    },
  },
});
