import React from 'react';
import { Text as ReactPdfText, type TextProps } from '@react-pdf/renderer';

import { receiptPdfTextRuns } from './receiptPdfText';

export const PdfText: React.FC<React.PropsWithChildren<TextProps>> = ({ children, ...props }) => {
  const value = React.Children.toArray(children).join('');
  return (
    <ReactPdfText {...props}>
      {receiptPdfTextRuns(value).map((run, index) => (
        <ReactPdfText style={{ fontFamily: run.family }} key={`${index}-${run.text}`}>
          {run.text}
        </ReactPdfText>
      ))}
    </ReactPdfText>
  );
};
