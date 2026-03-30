import axios from "axios";
import { Document } from "@/types";

const api = axios.create({ baseURL: "http://localhost:8000/api" });

export default api;

export const uploadDocuments = (files: File[]) => {
  const form = new FormData();
  files.forEach((f) => form.append("files", f));
  return api.post<Document[]>("/documents/upload", form);
};

export const listDocuments = (params?: Record<string, string>) =>
  api.get<{ items: Document[]; page: number }>("/documents", { params });

export const getDocument = (id: string) =>
  api.get<Document>(`/documents/${id}`);

export const updateDocument = (id: string, extracted_data: object) =>
  api.patch<Document>(`/documents/${id}`, { extracted_data });

export const finalizeDocument = (id: string) =>
  api.post<Document>(`/documents/${id}/finalize`);

export const retryDocument = (id: string) =>
  api.post<Document>(`/documents/${id}/retry`);

export const exportDocument = (id: string, fmt: "json" | "csv") =>
  window.open(`http://localhost:8000/api/documents/${id}/export/${fmt}`);
