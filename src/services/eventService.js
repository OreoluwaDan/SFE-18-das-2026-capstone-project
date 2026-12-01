// Event rules for the API. The repository is passed in, never imported.
import { DomainError } from '../domain/errors.js';
import { searchEvents, summarizeEvent } from '../domain/eventSearch.js';
import { newId } from '../domain/ids.js';
import { assertCanPublish, validateEventDetails, validateTierDetails } from '../domain/validation.js';
import { requireUserId } from './requireUserId.js';

// organizerId acts like a password until Build 7, so the public never sees it.
function withoutOrganizer({ organizerId, ...event }) {
  return event;
}

const withSeatsLeft = (tier) => ({ ...tier, seatsLeft: tier.capacity - tier.sold });

export function createEventService({ repository }) {
  async function findEvent(eventId) {
    const event = await repository.findEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found');
    return event;
  }

  async function summarize(event) {
    return summarizeEvent(withoutOrganizer(event), await repository.listTiersForEvent(event.id));
  }

  // Ownership is not checked until Build 7.
  async function setStatus(userId, eventId, status) {
    requireUserId(userId);
    const event = await findEvent(eventId);
    if (status === 'published') {
      assertCanPublish(await repository.listTiersForEvent(eventId));
    }
    return repository.updateEvent({ ...event, status });
  }

  return {
    async createEvent(userId, input) {
      const organizerId = requireUserId(userId);
      const event = { id: newId(), organizerId, ...validateEventDetails(input), status: 'draft' };
      return repository.insertEvent(event);
    },

    async addTier(userId, eventId, input) {
      requireUserId(userId);
      await findEvent(eventId);
      const tier = { id: newId(), eventId, ...validateTierDetails(input), sold: 0 };
      return withSeatsLeft(await repository.insertTier(tier));
    },

    publishEvent(userId, eventId) {
      return setStatus(userId, eventId, 'published');
    },

    unpublishEvent(userId, eventId) {
      return setStatus(userId, eventId, 'draft');
    },

    async searchPublished(criteria, sortBy) {
      const events = (await repository.listEvents()).filter((e) => e.status === 'published');
      return searchEvents(await Promise.all(events.map(summarize)), criteria, sortBy);
    },

    // To the public, a draft does not exist.
    async getPublishedEvent(eventId) {
      const event = await findEvent(eventId);
      if (event.status !== 'published') throw new DomainError('NOT_FOUND', 'Event not found');
      const tiers = await repository.listTiersForEvent(eventId);
      return { ...(await summarize(event)), tiers: tiers.map(withSeatsLeft) };
    },
  };
}