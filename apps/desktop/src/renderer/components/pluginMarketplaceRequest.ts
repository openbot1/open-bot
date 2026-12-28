/** Latest-request gate for renderer work that can outlive a selection or view. */
export class LatestMarketplaceRequest {
  private generation = 0;
  private active = false;

  activate(): void {
    this.active = true;
  }

  begin(): number {
    this.active = true;
    this.generation += 1;
    return this.generation;
  }

  isCurrent(generation: number): boolean {
    return this.active && generation === this.generation;
  }

  invalidate(): void {
    this.generation += 1;
    this.active = false;
  }
}
