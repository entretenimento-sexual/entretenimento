export interface PhotoRatingSummary {
  readonly rating: number | null;
  readonly ratingsCount: number;
  readonly ratingAverage: number;
  readonly assetVersion: number;
}

export interface PhotoRatingRequest {
  readonly ownerUid: string;
  readonly photoId: string;
  readonly action: 'read' | 'set' | 'remove';
  readonly assetVersion?: number;
  readonly rating?: number;
}

