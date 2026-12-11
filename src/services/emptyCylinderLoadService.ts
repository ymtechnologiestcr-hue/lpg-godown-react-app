import axios from 'axios';

import api, { API_BASE_URL } from './api';
import { fetchCachedQuery, queryClient } from './queryClient';
import type {
  EmptyCylinderLoad,
  EmptyCylinderLoadDetail,
  PurchaseManagerOption,
} from '../types';

import { Platform } from 'react-native';
import { getCachedAuthToken } from './storage/appStorageCache';
import { resolveMediaUrl } from '../utils/mediaUrl';

// Reliable fetch wrapper for FormData uploads on React Native to bypass Axios bugs.
const fetchUpload = async (url: string, formData: FormData) => {
  const token = await getCachedAuthToken();
  const res = await fetch(`${API_BASE_URL}${url}`, {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: formData,
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err: any = new Error(json?.message || "Upload failed");
    err.isAxiosError = true;
    err.response = { status: res.status, data: json };
    throw err;
  }
  return json;
};

// Upload the IOC invoice/photo and return the server-hosted URL. Mirrors the
// odometer upload but targets the supporting-document endpoint.
export const uploadEmptyLoadInvoice = async (localUri: string): Promise<string> => {
  const filename = localUri.split('/').pop() ?? 'invoice.jpg';
  const match = /\.(\w+)$/.exec(filename);
  const ext = match?.[1]?.toLowerCase();
  const mimeType =
    ext === 'png'
      ? 'image/png'
      : ext === 'webp'
        ? 'image/webp'
        : 'image/jpeg';

  const formData = new FormData();
  if (Platform.OS === 'web') {
    const response = await fetch(localUri);
    const blob = await response.blob();
    formData.append('file', blob, filename);
  } else {
    formData.append('file', { uri: localUri, name: filename, type: mimeType } as unknown as Blob);
  }

  const res = await fetchUpload('/upload/supporting-document', formData);
  const resolvedUrl = resolveMediaUrl(res?.url ?? res?.pathname ?? null);
  if (!resolvedUrl) {
    throw new Error('Server did not return a valid document URL');
  }
  return resolvedUrl;
};

export const getPurchaseManagers = (
  forceRefresh = false,
): Promise<PurchaseManagerOption[]> =>
  fetchCachedQuery(
    ["purchase-managers"],
    async () => {
      const res = await api.get<{
        success: boolean;
        data: PurchaseManagerOption[];
      }>("/empty-cylinder-loads/purchase-managers");
      return res.data.data ?? [];
    },
    60_000,
    forceRefresh,
  );

export const createEmptyCylinderLoad = async (payload: {
  assigned_by?: number | null;
  purchase_manager_id: number;
  vehicle_number: string;
  erv_number: string;
  items: { product_id: number; quantity: number; defective_quantity?: number }[];
}) => {
  const res = await api.post('/empty-cylinder-loads', payload);
  queryClient.invalidateQueries({ queryKey: ["empty-cylinder-loads"] });
  return res.data;
};

export const updateEmptyCylinderLoad = async (
  loadId: string | number,
  payload: {
    purchase_manager_id?: number;
    vehicle_number: string;
    erv_number: string;
    items: { product_id: number; quantity: number; defective_quantity?: number }[];
  }
) => {
  const res = await api.put(`/empty-cylinder-loads/${loadId}`, payload);
  queryClient.invalidateQueries({ queryKey: ["empty-cylinder-loads"] });
  return res.data;
};

export const cancelEmptyCylinderLoad = async (loadId: string | number) => {
  const res = await api.put(`/empty-cylinder-loads/${loadId}/cancel`);
  queryClient.invalidateQueries({ queryKey: ["empty-cylinder-loads"] });
  return res.data;
};

export const getEmptyCylinderLoads = async (params?: {
  purchaseManagerId?: number;
  status?: string;
}, forceRefresh = false): Promise<EmptyCylinderLoad[]> =>
  fetchCachedQuery(
    ["empty-cylinder-loads", params ?? {}],
    async () => {
      const res = await api.get<{
        success: boolean;
        data: EmptyCylinderLoad[];
      }>("/empty-cylinder-loads", { params });
      return res.data.data ?? [];
    },
    30_000,
    forceRefresh,
  );

export const getEmptyCylinderLoadDetail = (
  loadId: string | number,
  forceRefresh = false,
): Promise<EmptyCylinderLoadDetail> =>
  fetchCachedQuery(
    ["empty-cylinder-loads", "detail", loadId],
    async () => {
      const res = await api.get<{
        success: boolean;
        data: EmptyCylinderLoadDetail;
      }>(`/empty-cylinder-loads/${loadId}`);
      return res.data.data;
    },
    30_000,
    forceRefresh,
  );

export const acceptEmptyCylinderLoad = async (loadId: string | number) => {
  const res = await api.put(`/empty-cylinder-loads/${loadId}/accept`);
  queryClient.invalidateQueries({ queryKey: ["empty-cylinder-loads"] });
  queryClient.invalidateQueries({ queryKey: ["purchase"] });
  return res.data;
};

export const rejectEmptyCylinderLoad = async (
  loadId: string | number,
  reason: string
) => {
  const res = await api.put(`/empty-cylinder-loads/${loadId}/reject`, { reason });
  queryClient.invalidateQueries({ queryKey: ["empty-cylinder-loads"] });
  return res.data;
};

export const completeEmptyCylinderLoad = async (
  loadId: string | number,
  invoiceUrl?: string | null
) => {
  const res = await api.put(`/empty-cylinder-loads/${loadId}/complete`, {
    invoiceUrl: invoiceUrl ?? null,
  });
  queryClient.invalidateQueries({ queryKey: ["empty-cylinder-loads"] });
  queryClient.invalidateQueries({ queryKey: ["purchase"] });
  return res.data;
};
