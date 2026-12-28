import { useState, useEffect } from 'react';
import type { Job } from '../types';
import * as api from '../services/api';

/**
 * Hook para manejar la lista de ofertas y la paginación.
 * @returns Funciones y estado de la bandeja de ofertas.
 */
export function useJobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalJobs, setTotalJobs] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string>('');

  useEffect(() => {
    fetchJobs(currentPage);
    // Polling cada 10 segundos
    const interval = setInterval(() => fetchJobs(currentPage), 10000);
    return () => clearInterval(interval);
  }, [currentPage]);

  /**
   * Carga las ofertas correspondientes a la página indicada.
   * @param {number} page Número de página.
   */
  const fetchJobs = async (page: number) => {
    try {
      const data = await api.getJobs(page, 20);
      setJobs(data.jobs);
      setTotalPages(data.totalPages);
      setTotalJobs(data.total);
    } catch (err) {
      console.error('Error fetching jobs:', err);
    }
  };

  /**
   * Actualiza el estado de una oferta individual.
   * @param {number} id Identificador de la oferta.
   * @param {string} newStatus Nuevo estado a asignar (e.g., 'Postulado', 'Descartado').
   */
  const updateStatus = async (id: number, newStatus: string) => {
    try {
      await api.updateJobStatus(id, newStatus);
      setStatusMsg(newStatus === 'Descartado' ? 'Oferta descartada. Se eliminará automáticamente en 1 hora.' : 'Estado actualizado.');
      setTimeout(() => setStatusMsg(''), 5000);
      fetchJobs(currentPage);
    } catch (err) {
      console.error('Error updating job status:', err);
    }
  };

  return {
    jobs,
    currentPage,
    totalPages,
    totalJobs,
    statusMsg,
    setCurrentPage,
    updateStatus
  };
}
