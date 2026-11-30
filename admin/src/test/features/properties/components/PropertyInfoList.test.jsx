import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PropertyInfoList, propertyInfoRows } from '@/features/properties/components/PropertyInfoList';

const area = (over = {}) => ({ carpetSqFt: null, builtUpSqFt: null, superBuiltUpSqFt: null, plotSqFt: null, ...over });
const labels = (rows) => rows.map((r) => r.label);

describe('propertyInfoRows', () => {
  it('shows unit number, configuration and the largest area for an apartment', () => {
    const rows = propertyInfoRows({ title: 'Skyline Towers', projectName: 'Skyline Towers', unitNumber: 'T2-1204', type: 'apartment', configuration: '3 BHK', area: area({ carpetSqFt: 1120, superBuiltUpSqFt: 1380 }), priceMinor: 11500000000 });
    expect(rows.slice(0, 3)).toEqual([
      { label: 'Unit Number', value: 'T2-1204', tone: undefined },
      { label: 'Configuration', value: '3 BHK', tone: undefined },
      { label: 'Super Area', value: '1,380 sq. ft.', tone: undefined },
    ]);
    expect(labels(rows)).not.toContain('Project'); // already in the property name
  });

  it('falls back from super area to built-up and then carpet area', () => {
    expect(labels(propertyInfoRows({ title: 'A', type: 'apartment', area: area({ builtUpSqFt: 900, carpetSqFt: 700 }) }))).toContain('Built-up Area');
    expect(labels(propertyInfoRows({ title: 'A', type: 'villa', area: area({ carpetSqFt: 700 }) }))).toContain('Carpet Area');
  });

  it('shows unit number and property type for a plot, and plot area only when recorded', () => {
    const rows = propertyInfoRows({ title: 'Palm Enclave', projectName: 'Palm Enclave', unitNumber: 'P-02', type: 'plot', area: area() });
    expect(labels(rows)).toEqual(['Unit Number', 'Property Type']);
    expect(rows[1].value).toBe('Plot'); // no project type known
    expect(propertyInfoRows({ title: 'P', type: 'plot', projectType: 'residential' })[0].value).toBe('Residential Plot');
    expect(propertyInfoRows({ title: 'P', type: 'plot', projectType: 'plotted' })[0].value).toBe('Residential Plot');
    expect(propertyInfoRows({ title: 'P', type: 'plot', projectType: 'commercial' })[0].value).toBe('Commercial Plot');
    expect(propertyInfoRows({ title: 'P', type: 'plot', projectType: 'mixed_use' })[0].value).toBe('Plot');
    expect(labels(propertyInfoRows({ title: 'P', type: 'plot', area: area({ plotSqFt: 2400 }) }))).toContain('Plot Area');
  });

  it('shows property type, floor and area for commercial types, and names the project when the title does not', () => {
    const rows = propertyInfoRows({ title: 'Unit 514', projectName: 'Baner Business Hub', unitNumber: 'B-514', type: 'office', floor: 5, totalFloors: 12, area: area({ builtUpSqFt: 780 }) });
    expect(labels(rows)).toEqual(['Project', 'Unit Number', 'Property Type', 'Floor', 'Built-up Area']);
    expect(rows.find((r) => r.label === 'Floor').value).toBe('5 of 12');
  });

  it('leaves out every empty value and works on the slim record the unit picker returns', () => {
    expect(propertyInfoRows({ title: 'Lakeview Villa', unitNumber: null, projectName: null, configuration: '  ', priceMinor: undefined })).toEqual([]);
    const slim = propertyInfoRows({ id: 'u1', title: 'Unit 1', unitNumber: '1', projectName: 'Acme', priceMinor: 500000 });
    expect(labels(slim)).toEqual(['Project', 'Unit Number', 'Price']);
  });

  it('lists every recorded attribute in the full variant, without repeating the name, project or unit', () => {
    const rows = propertyInfoRows(
      { title: 'T', projectName: 'P', unitNumber: '9', type: 'apartment', listingPurpose: 'sale', configuration: '2 BHK', bedrooms: 2, bathrooms: null, floor: 3, totalFloors: 10, facing: 'north_east', area: area({ carpetSqFt: 800 }), address: { city: 'Pune' }, amenities: ['Gym', 'Pool'], priceMinor: 100 },
      { variant: 'full' },
    );
    expect(labels(rows)).toEqual(['Type', 'For', 'Configuration', 'Bedrooms / bathrooms', 'Floor', 'Carpet Area', 'Facing', 'City', 'Price', 'Amenities']);
    expect(rows.find((r) => r.label === 'Facing').value).toBe('North-East');
  });
});

describe('PropertyInfoList', () => {
  it('renders the name as the heading with label and value rows, and no empty rows', () => {
    render(<PropertyInfoList property={{ title: 'Skyline Towers', projectName: 'Skyline Towers', unitNumber: 'T2-1204', type: 'apartment', configuration: '3 BHK', area: area({ superBuiltUpSqFt: 1380 }) }} />);
    expect(screen.getByText('Skyline Towers')).toBeInTheDocument();
    const list = screen.getByText('Unit Number').closest('dl');
    expect(within(list).getByText('T2-1204')).toBeInTheDocument();
    expect(within(list).getByText('1,380 sq. ft.')).toBeInTheDocument();
    expect(within(list).queryByText('—')).not.toBeInTheDocument();
  });
});
