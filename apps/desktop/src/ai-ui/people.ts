// Chat between people as the window knows it (DTD-2335). VI: Chat giữa người với người như cửa sổ biết (DTD-2335).
import { create } from 'zustand';
import type { PeopleState } from '../ai/types';
import { api } from './api';
import { useApp } from './store';

export const usePeople = create<PeopleState>(() => ({ stage: 'off', address: '', unread: 0 }));
export const openPeople = () => useApp.setState({ view: 'people' });

export function listenToPeople() {
   const show = (state: PeopleState) => usePeople.setState(state, true);
   api.people.onState(show);
   api.people.onShow(openPeople);
   void api.people.state().then(show);
}
