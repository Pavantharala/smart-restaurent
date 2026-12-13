export interface LodgeRoom {
  id: string;
  lodgeName: string;
  roomNumber: string;
  roomServiceName: string;
  qrToken: string;
  isEnabled: boolean;
  activeOrderId?: string;
  activeOrderOwnerUid?: string;
  createdAt: string;
  updatedAt: string;
  updatedByUid?: string;
}
