import api from './api';

export const getGodownDashboardData = async () => {
  const res = await api.get('/godown/dashboard');
  return res.data.data;
};

export const getStockInLoads = async () => {
  const res = await api.get('/godown/stock-in-loads');
  return res.data.data;
};

export const getStockInLoadDetail = async (loadId: string | number) => {
  const res = await api.get(`/godown/stock-in-loads/${loadId}`);
  return res.data.data;
};

export const approveStockInLoad = async (
  loadId: string | number,
  payload?: { sqcEntries?: any[] }
) => {
  const res = await api.put(`/godown/stock-in-loads/${loadId}/approve`, payload || {});
  return res.data;
};

export const getDriverLists = async () => {
  const res = await api.get('/godown/drivers');
  return res.data.data;
};

export const getCylinderProducts = async () => {
  const res = await api.get('/godown/products');
  return res.data.data;
};

export const getDispatchableCylinderProducts = async () => {
  const res = await api.get('/godown/products?mode=dispatch');
  return res.data.data;
};

export const getStockOutLoads = async () => {
  const res = await api.get('/godown/stock-out-loads');
  return res.data.data;
};

export const createStockOutLoad = async (payload: {
  driver_id: number;
  reference_id?: number | string;
  items: {
    product_id: number;
    empty_quantity: number;
    defective_quantity: number;
  }[];
}) => {
  const res = await api.post('/godown/stock-out-loads', payload);
  return res.data;
};

export const getStockOutLoadDetail = async (loadId: string | number) => {
  const res = await api.get(`/godown/stock-out-loads/${loadId}`);
  return res.data.data;
};

export const approveStockOutLoad = async (loadId: string | number) => {
  const res = await api.put(`/godown/stock-out-loads/${loadId}/approve`);
  return res.data;
};

export const getDefectiveLoads = async () => {
  const res = await api.get('/godown/defective-loads');
  return res.data.data;
};

export type DefectiveDetailsPayload = {
  damage_type?: string | null;
  serial_number?: string | null;
  net_weight?: number | string | null;
  notes?: string | null;
  customer_id?: number | null;
};

export const createDefectiveLoad = async (payload: {
  stock_from: 'depot' | 'godown' | 'driver';
  driver_id?: number | null;
  reference_id?: number | string;
  bay_location?: string;
  notes?: string;
  damage_type?: string | null;
  serial_number?: string | null;
  net_weight?: number | string | null;
  items: {
    product_id: number;
    quantity: number;
  }[];
}) => {
  const res = await api.post('/godown/defective-loads', payload);
  return res.data;
};

export const getDeliveryDrivers = async (
  filter: 'today' | 'yesterday' | 'week' = 'today'
) => {
  const res = await api.get(`/godown/delivery-drivers?filter=${filter}`);
  return res.data.data;
};

export type DriverInHandStockRow = {
  driverId: number;
  driverName: string;
  productId: number;
  productName: string;
  productType: string;
  allocatedQty: number;
  deliveredQty: number;
  emptyReturnedQty: number;
  defectiveReturnedQty: number;
  inHandQty: number;
};

export const getDriverInHandStock = async (): Promise<DriverInHandStockRow[]> => {
  const res = await api.get('/godown/delivery-drivers/in-hand-stock');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const getDriverDayWiseSummary = async (driverId: number) => {
  const res = await api.get(`/godown/drivers/${driverId}/day-wise-summary`);
  return res.data.data;
};

export const createDriverAllocation = async (payload: {
  driver_id: number;
  client_tx_id: string;
  items: {
    product_id: number;
    quantity: number;
  }[];
}) => {
  const res = await api.post('/godown/driver-allocation', payload);
  return res.data;
};

export const getReturnsToday = async () => {
  const res = await api.get('/godown/returns-today');
  return res.data.data;
};

export const approveReturnByCondition = async (payload: {
  driver_id: number;
  condition: 'empty' | 'normal' | 'defective';
  damage_type?: string | null;
  serial_number?: string | null;
  net_weight?: number | string | null;
  notes?: string | null;
  customer_id?: number | null;
}) => {
  const res = await api.put('/godown/returns-today/approve', payload);
  return res.data;
};

export const getTransferEmptyReturns = async () => {
  const res = await api.get('/godown/transfer-empty-returns');
  return res.data.data;
};

export const approveTransferEmptyReturn = async (id: number) => {
  const res = await api.put('/godown/transfer-empty-returns/approve', { id });
  return res.data;
};

export const cancelStockOutLoad = async (loadId: string | number) => {
  const res = await api.put(`/godown/stock-out-loads/${loadId}/cancel`);
  return res.data;
};

export const getCommercialBookings = async (params?: {
  search?: string;
  status?: 'ALL' | 'PENDING' | 'DONE';
}) => {
  const res = await api.get('/godown/commercial-bookings', {
    params,
  });

  return res.data.data;
};

export const approveCommercialBooking = async (
  bookingId: string | number
) => {
  const res = await api.put(
    `/godown/commercial-bookings/${bookingId}/approve`
  );

  return res.data;
};

export type GodownVehicle = {
  id: number;
  vehicleNumber: string;
  driverName?: string | null;
  driverPhone?: string | null;
  capacity?: number | null;
  status: string;
};

export const getGodownVehicles = async (): Promise<GodownVehicle[]> => {
  const res = await api.get('/godown/vehicles');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const updateDefectiveLoad = async (
  referenceId: string | number,
  payload: {
    items: {
      product_id: number;
      quantity: number;
    }[];
  }
) => {
  const res = await api.put(`/godown/defective-loads/${referenceId}`, payload);
  return res.data;
};

export const cancelDefectiveLoad = async (referenceId: string | number) => {
  const res = await api.put(`/godown/defective-loads/${referenceId}/cancel`);
  return res.data;
};

export const reviewDefectiveLoad = async (
  referenceId: string | number,
  action: 'APPROVE' | 'REJECT',
  details?: DefectiveDetailsPayload
) => {
  const res = await api.put(`/godown/defective-loads/${referenceId}/review`, {
    action,
    ...(details || {}),
  });
  return res.data;
};

// Req 6.4: Defective Damage / Leakage Types
export type DamageTypeItem = {
  id: number;
  name: string;
  isDefault?: boolean;
};

export const getDamageTypes = async (): Promise<DamageTypeItem[]> => {
  const res = await api.get('/godown/damage-types');
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const createDamageType = async (name: string): Promise<DamageTypeItem> => {
  const res = await api.post('/godown/damage-types', { name });
  return res.data?.data;
};

// Req 8: PDC Register
export const getPdcRegister = async (params?: { startDate?: string; endDate?: string }) => {
  const res = await api.get('/godown/pdc-register', { params });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export type PdcEntry = {
  check_date?: string;
  vehicle_id?: number | null;
  vehicle_no?: string;
  driver_id?: number | null;
  delivery_boy_name?: string;
  product_id?: number | null;
  category?: string;
  trip_no?: string;
  no_of_cylinders: number;
  weight_check: 'OK' | 'NOT_OK';
  seal_ok: 'OK' | 'NOT_OK';
  bung_leak: 'NO' | 'YES';
  body_leak: 'NO' | 'YES';
  st_due: 'NO' | 'YES';
  signature?: string;
  remarks?: string;
};

export const createPdcEntry = async (payload: PdcEntry | { entries: PdcEntry[] }) => {
  const res = await api.post('/godown/pdc-register', payload);
  return res.data;
};

// Req 9: SQC Register
export const getSqcRegister = async (params?: { startDate?: string; endDate?: string }) => {
  const res = await api.get('/godown/sqc-register', { params });
  return Array.isArray(res.data?.data) ? res.data.data : [];
};

export const createSqcEntry = async (payload: {
  check_date?: string;
  load_id?: number | null;
  truck_no?: string;
  invoice_no?: string;
  invoice_date?: string;
  quantity?: number;
  driver_name?: string;
  drawn_by?: string;
  serial_number?: string;
  test_date?: string;
  presence_of_seal?: 'YES' | 'NO';
  bung_leak?: 'NO' | 'YES';
  body_leak?: 'NO' | 'YES';
  gross_weight?: number | null;
  tare_weight?: number | null;
  net_weight?: number | null;
  remarks?: string;
}) => {
  const res = await api.post('/godown/sqc-register', payload);
  return res.data;
};
