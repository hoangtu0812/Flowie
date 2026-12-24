'use client';
import { createContext } from 'react';
import type { DocumentMermaidConfig } from '@/lib/document-front-matter';
export const MarkdownContext = createContext<{
   documentMedia: boolean;
   /** Shows only pictures stored in Flowie. VI: Chỉ hiện ảnh lưu trong Flowie. */
   attachmentsOnly?: boolean;
   config?: DocumentMermaidConfig;
}>({ documentMedia: false });
