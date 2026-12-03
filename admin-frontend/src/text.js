/** Old activity lines carry raw decimals: ₹383.72543999 reads ₹383.73 */
export const tidyAmounts = (t) => String(t).replace(/₹\s?(\d+\.\d{3,})/g, (_, n) => `₹${Number(n).toFixed(2)}`);
