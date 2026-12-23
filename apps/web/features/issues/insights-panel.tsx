'use client';

import dynamic from 'next/dynamic';
import { LoadingState } from '@/components/common/loading-state';

// The chart library loads when the panel opens, not with every issue list (DTD-1901).
// VI: Thư viện biểu đồ chỉ tải khi mở bảng này, không đi kèm mọi danh sách công việc (DTD-1901).
export const InsightsPanel = dynamic(
   () => import('./insights-panel-content').then((module) => module.InsightsPanel),
   { ssr: false, loading: () => <LoadingState label="Loading insights…" /> }
);
