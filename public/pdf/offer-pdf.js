'use strict';

window.makeOfferPdf = function (offer) {
  const [header, parties, scope, items, totals, notes, bank] = offer.children;
  const title = header.querySelector('h1').textContent.trim();
  const color = {ink:'#1c3037', muted:'#516970', accent:'#17666b', line:'#d1dadd', tint:'#edf3f3'};

  function formattedLine(element) {
    const text = Array.from(element.childNodes, node => {
      if (node.nodeName === 'BR') return '\n';
      if (node.nodeType === Node.ELEMENT_NODE) {
        return {text:node.textContent, bold:node.matches('b, strong')};
      }
      return node.textContent;
    });
    return {text, bold:element.matches('b, strong'), margin:[0,0,0,4]};
  }

  function detailSection(section) {
    return {
      margin:[0,15,0,0],
      stack:Array.from(section.children, element => element.matches('h2')
        ? {text:element.textContent.trim(), style:'sectionTitle'}
        : formattedLine(element)),
    };
  }

  const itemRows = Array.from(items.rows, row =>
    Array.from(row.cells, (cell, column) => ({
      text:cell.textContent.trim(),
      bold:cell.matches('th'),
      alignment:column === 0 ? 'left' : 'right',
    }))
  );
  const totalRows = Array.from(totals.children, row =>
    Array.from(row.children, (element, column) => ({
      text:element.textContent.trim(),
      bold:column === 1 || row.matches('.grand'),
      fontSize:row.matches('.grand') ? 14 : 10,
      color:row.matches('.grand') ? color.accent : color.ink,
      alignment:column === 0 ? 'left' : 'right',
      noWrap:column === 1,
    }))
  );

  const content = [
    {text:title, style:'title'},
    {text:header.children[1].textContent.trim(), fontSize:11},
    {text:header.querySelector('.meta').textContent.trim(), style:'meta'},
    {
      canvas:[{type:'line', x1:0, y1:0, x2:507, y2:0, lineWidth:2, lineColor:color.accent}],
      margin:[0,11,0,16],
    },
    {
      columns:Array.from(parties.children, party => ({
        width:'*',
        stack:Array.from(party.children, formattedLine),
      })),
      columnGap:22,
    },
    detailSection(scope),
    {
      margin:[0,8,0,0],
      table:{headerRows:1, dontBreakRows:true, widths:['*','auto','auto','auto'], body:itemRows},
      layout:{
        hLineWidth:index => index === 0 ? 0 : 0.6,
        hLineColor:() => color.line,
        vLineWidth:() => 0,
        fillColor:index => index === 0 ? color.tint : null,
        paddingLeft:() => 6,
        paddingRight:() => 6,
        paddingTop:() => 7,
        paddingBottom:() => 7,
      },
    },
    {
      margin:[150,11,0,0],
      table:{dontBreakRows:true, widths:['*','auto'], body:totalRows},
      layout:{
        hLineWidth:index => index === totalRows.length - 1 ? 1.5 : index === 0 ? 0 : 0.6,
        hLineColor:index => index === totalRows.length - 1 ? color.accent : color.line,
        vLineWidth:() => 0,
        paddingLeft:() => 0,
        paddingRight:() => 0,
        paddingTop:() => 6,
        paddingBottom:() => 6,
      },
    },
    detailSection(notes),
    {text:bank.textContent.trim(), style:'meta', margin:[0,13,0,0]},
  ];

  return window.pdfMake.createPdf({
    info:{title},
    pageSize:'A4',
    pageMargins:[44,42,44,42],
    defaultStyle:{font:'Roboto', fontSize:10, color:color.ink, lineHeight:1.12},
    styles:{
      title:{fontSize:27, bold:true, color:color.accent, margin:[0,0,0,4]},
      meta:{fontSize:9, color:color.muted, margin:[0,4,0,0]},
      sectionTitle:{fontSize:13, bold:true, color:color.accent, margin:[0,0,0,6]},
    },
    content,
  }).getBlob();
};
