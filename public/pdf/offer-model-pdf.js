'use strict';

window.makeOfferPdf = async function (model, onWarning) {
  const makeBlob = offer => window.pdfMake.createPdf(PUROffers.buildPdfDefinition(offer)).getBlob();
  let blob;
  let warning = model.logoWarning;
  try {
    blob = await makeBlob(model);
  } catch (error) {
    if (!model.logo) throw error;
    blob = await makeBlob({ ...model, logo: '' });
    warning = 'Firemní logo se nepodařilo vložit. PDF je připravené bez loga.';
  }
  if (warning) onWarning?.(warning);
  return blob;
};
