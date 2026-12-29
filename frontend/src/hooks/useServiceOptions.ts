import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { productCategoriesApi } from '../api/productsApi';
import { attributesApi } from '../api/attributesApi';

/** One entry of the service list the counter chooses from. */
export interface ServiceOption {
  /** Unique id in the list: the category id, or minus the document type id. */
  id: number;
  name: string;
  categoryId: number;
  /** Set for the documents of the guided Bill Book service: Bill Book, Letter Pad, Delivery Challan ... */
  documentOptionId: number | null;
  /** The category the entry belongs to (so a search for "stationery" still finds Letter Pad). */
  family: string;
}

/**
 * The services as the shop names them. The document types of "Bill Books & Stationery" are listed as services of their own,
 * next to all the others; they keep one shared price list, so a rate is changed once.
 */
export function useServiceOptions(): { services: ServiceOption[]; isLoading: boolean } {
  const categoriesQuery = useQuery({ queryKey: ['product-categories'], queryFn: productCategoriesApi.list });
  const categories = useMemo(() => (categoriesQuery.data ?? []).filter((c) => c.is_active), [categoriesQuery.data]);
  const guided = categories.filter((c) => c.guided_flow === 'bill_book');
  const documentQueries = useQueries({
    queries: guided.map((c) => ({ queryKey: ['attributes', c.id], queryFn: () => attributesApi.list(c.id) })),
  });
  const documentData = documentQueries.map((q) => q.data);
  const loadingDocuments = documentQueries.some((q) => q.isLoading);

  const services = useMemo(() => {
    const list: ServiceOption[] = [];
    for (const c of categories) {
      const at = guided.findIndex((g) => g.id === c.id);
      const documents = at < 0 ? [] : (documentData[at] ?? [])
        .find((a) => a.name === 'Document Type' && a.is_active)?.options
        .filter((o) => o.is_active)
        // "Bill Book" first, the others as they are ordered in Pricing Setup
        .sort((a, b) => Number(b.value === 'Bill Book') - Number(a.value === 'Bill Book') || a.display_order - b.display_order) ?? [];
      if (documents.length) {
        list.push(...documents.map((o) => ({ id: -o.id, name: o.value, categoryId: c.id, documentOptionId: o.id, family: c.name })));
      } else {
        list.push({ id: c.id, name: c.name, categoryId: c.id, documentOptionId: null, family: c.name });
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, JSON.stringify(documentData)]);

  return { services, isLoading: categoriesQuery.isLoading || loadingDocuments };
}
